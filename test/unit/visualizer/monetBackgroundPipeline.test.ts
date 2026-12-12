// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_MONET_BACKGROUND_TUNING } from '@/types';
import { DEFAULT_THEME } from '@/services/baseThemes';

// 用可控的异步回包验证莫奈背景的图片加载、请求合并和失败恢复，无需真实网络和画布。
const options = { theme: DEFAULT_THEME, tuning: DEFAULT_MONET_BACKGROUND_TUNING, coverUrl: '/__folia_cover/test' };
const posted = vi.fn();
const decoded = vi.fn();
const closeBitmap = vi.fn();
let car = true;
vi.mock('@/android/nativeBridge', () => ({ isAndroidCar: () => car }));
vi.mock('@/hooks/useReducedMotionFor', () => ({ useReducedMotionFor: () => true }));
let wantMonetBackgroundUrl: typeof import('@/components/visualizer/monet/monetBackgroundPipeline').wantMonetBackgroundUrl;

beforeEach(async () => {
    vi.resetModules();
    car = true;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    vi.stubGlobal('Image', class {
        src = '';
        crossOrigin = '';
        decode() {
            decoded(this.src, this.crossOrigin);
            return Promise.resolve();
        }
    });
    vi.stubGlobal('createImageBitmap', async (image: HTMLImageElement) => ({ source: image.src, close: closeBitmap }));
    vi.stubGlobal('Worker', class {
        onmessage!: (event: MessageEvent) => void;
        postMessage({ id, image }: { id: number; image: { source: string } }) {
            const error = posted(image.source);
            const data = error ? { id, error } : { id, picture: new Blob(['jpeg']) };
            queueMicrotask(() => this.onmessage(new MessageEvent('message', { data })));
        }
    });
    let id = 0;
    vi.stubGlobal('URL', class extends URL {
        static createObjectURL = vi.fn(() => `blob:painted-${++id}`);
        static revokeObjectURL = vi.fn();
    });
    ({ wantMonetBackgroundUrl } = await import('@/components/visualizer/monet/monetBackgroundPipeline'));
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.clearAllMocks();
});

const loadAndRelease = async (coverUrl: string) => {
    const request = wantMonetBackgroundUrl({ ...options, coverUrl });
    const url = await request.url;
    request.release();
    return url;
};

describe('莫奈封面背景', () => {
    it.each([
        ['/__folia_cover/test', 'anonymous'],
        ['https://example.org/cover.jpg', 'anonymous'],
        ['blob:https://localhost/1', ''],
        ['data:image/png;base64,AAAA', ''],
    ])('来源 %s 使用 crossOrigin %j', async (coverUrl, crossOrigin) => {
        const layer = wantMonetBackgroundUrl({ ...options, coverUrl });
        expect(await layer.url).toBe('blob:painted-1');
        expect(decoded).toHaveBeenCalledWith(coverUrl, crossOrigin);
        layer.release();
    });

    it('首曲绘制失败后由下一次请求重试，同时请求和成功结果仍复用', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        posted.mockReturnValueOnce('SecurityError');
        const early = wantMonetBackgroundUrl(options);
        const shared = wantMonetBackgroundUrl(options);
        expect(shared.url).toBe(early.url);
        expect(await early.url).toBeNull();
        const timed = wantMonetBackgroundUrl(options);
        expect(await timed.url).toBe('blob:painted-1');
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('[MonetBackground]'), 'SecurityError');
        early.release();
        shared.release();
        timed.release();
        const repeated = wantMonetBackgroundUrl(options);
        expect(repeated.url).toBe(timed.url);
        expect(posted).toHaveBeenCalledTimes(2);
        repeated.release();
    });

    it('封面转位图异常后允许重试，已取消的图片不交给工作线程并释放位图', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const failure = new Error('bitmap failed');
        vi.stubGlobal('createImageBitmap', vi.fn(createImageBitmap).mockRejectedValueOnce(failure));
        const broken = wantMonetBackgroundUrl(options);
        expect(await broken.url).toBeNull();
        broken.release();
        const cancelled = wantMonetBackgroundUrl(options);
        cancelled.release();
        expect(await cancelled.url).toBeNull();
        expect(closeBitmap).toHaveBeenCalledTimes(1);
        expect(posted).not.toHaveBeenCalled();
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('[MonetBackground]'), failure);
        const next = wantMonetBackgroundUrl(options);
        expect(await next.url).toBe('blob:painted-1');
        next.release();
    });

    it('车机播放 128 首后只留最近用过的 4 张闲置背景，释放的都是自己的绘制结果', async () => {
        for (let i = 1; i <= 128; i++) await loadAndRelease(`blob:source-${i}`);
        expect(URL.createObjectURL).toHaveBeenCalledTimes(128);
        expect(vi.mocked(URL.revokeObjectURL).mock.calls.flat()).toEqual(
            Array.from({ length: 124 }, (_, index) => `blob:painted-${index + 1}`),
        );
        expect(await loadAndRelease('blob:source-125')).toBe('blob:painted-125');
        await loadAndRelease('blob:source-129');
        expect(URL.revokeObjectURL).toHaveBeenLastCalledWith('blob:painted-126');
        expect(await loadAndRelease('blob:source-1')).toBe('blob:painted-130');
    });

    it('网页静态预览仍可在原场景卸载后使用已复制的背景地址', async () => {
        car = false;
        for (let i = 1; i <= 6; i++) await loadAndRelease(`cover-${i}`);
        expect(await loadAndRelease('cover-1')).toBe('blob:painted-1');
        expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    });

    it('切歌时已进入工作线程的背景完成后仍计入闲置上限', async () => {
        for (let i = 1; i <= 4; i++) await loadAndRelease(`cover-${i}`);
        const pending = wantMonetBackgroundUrl(options);
        posted.mockImplementationOnce(() => pending.release());
        expect(await pending.url).toBe('blob:painted-5');
        expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:painted-1');
        expect(await loadAndRelease(options.coverUrl)).toBe('blob:painted-5');
    });

    it.each(['full-overlay', 'half-pane-gradient'] as const)('%s 旧图在下一张准备和淡出期间仍可用，卸载后可回收', async backgroundLayout => {
        const { act, createElement } = await import('react');
        const { createRoot } = await import('react-dom/client');
        const { default: Layer } = await import('@/components/visualizer/backgrounds/monet/MonetBackgroundLayer');
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const host = document.createElement('div');
        const root = createRoot(host);
        const tuning = { ...options.tuning, backgroundLayout };
        const show = (coverUrl: string) => act(async () => root.render(createElement(Layer, { ...options, coverUrl, tuning })));
        const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(180); });
        try {
            await show('cover-a');
            await settle();
            expect(host.querySelector('[style*="blob:painted-1"]')).not.toBeNull();
            await show('cover-b');
            for (let i = 1; i <= 5; i++) await loadAndRelease(`pending-${i}`);
            expect(URL.revokeObjectURL).not.toHaveBeenCalledWith('blob:painted-1');
            await settle();
            expect(host.querySelector('[style*="blob:painted-2"]')).not.toBeNull();
            if (backgroundLayout === 'full-overlay') {
                // 全幅模式的 AnimatePresence 会在下一张出现后暂时保留退出节点。
                expect(host.querySelector('[style*="blob:painted-1"]')).not.toBeNull();
                for (let i = 1; i <= 5; i++) await loadAndRelease(`fade-${i}`);
                expect(URL.revokeObjectURL).not.toHaveBeenCalledWith('blob:painted-1');
            }
        } finally {
            await act(async () => root.unmount());
        }
        for (let i = 1; i <= 5; i++) await loadAndRelease(`after-${i}`);
        expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:painted-1');
        expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:painted-2');
    });
});
