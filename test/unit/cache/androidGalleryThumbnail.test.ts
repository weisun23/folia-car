// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { markAndroidLibraryMotion, releaseAndroidLibraryMotion, requestAndroidCachedCover } from '@/hooks/useAndroidCachedCover';

// 使用真实队列及取消流程，只替换磁盘、JPEG编码和Blob读取边界。
const cache = vi.hoisted(() => ({ read: vi.fn(), load: vi.fn(), save: vi.fn(), song: vi.fn(), prepare: vi.fn() }));
vi.mock('@/services/coverCache', () => ({ getCachedCoverUrl: cache.read, loadCachedOrFetchCover: cache.load, saveCoverBlob: cache.save, fetchCoverBlob: async (url: string) => (await fetch(url)).blob() }));
vi.mock('@/services/onlineMusic/resourceCache', () => ({ getCachedSongCoverUrl: cache.song }));
vi.mock('@/services/localCollectionCoverSources', () => ({ prepareLocalCollectionCoverImage: cache.prepare }));
const url = 'https://cover.test/large.jpg';
const thumbKey = `cover_android_grid_thumb512_v1_${url}`;
const owner = {};
let controllers: AbortController[];
let source: Blob, thumb: Blob;
const signal = () => { const controller = new AbortController(); controllers.push(controller); return controller.signal; };

beforeEach(() => {
    vi.useFakeTimers(); controllers = [];
    source = new Blob(['source'], { type: 'image/jpeg' }); thumb = new Blob(['small'], { type: 'image/webp' });
    cache.read.mockReset().mockResolvedValue(null); cache.load.mockReset().mockResolvedValue('blob:original');
    cache.save.mockReset().mockResolvedValue(undefined); cache.song.mockReset().mockResolvedValue(null); cache.prepare.mockReset().mockResolvedValue(thumb);
    vi.stubGlobal('createImageBitmap', vi.fn());
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, blob: async () => source }));
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => setTimeout(() => callback(performance.now()), 16));
    vi.stubGlobal('cancelAnimationFrame', (id: ReturnType<typeof setTimeout>) => clearTimeout(id));
    vi.stubGlobal('URL', class extends URL { static createObjectURL = vi.fn(() => 'blob:thumbnail'); static revokeObjectURL = vi.fn(); });
});
afterEach(async () => {
    controllers.forEach(controller => controller.abort()); releaseAndroidLibraryMotion(owner);
    await vi.advanceTimersByTimeAsync(64); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks();
});

describe('Android图库JPEG缩图', () => {
    it('复用原图库缓存转成独立缩图，释放自己的原图URL并在下次跳过重建', async () => {
        const first = requestAndroidCachedCover(url, signal());
        await vi.advanceTimersByTimeAsync(64);
        await expect(first).resolves.toBe('blob:thumbnail');
        expect(cache.load).toHaveBeenCalledWith(`cover_android_grid_${url}`, url, false);
        expect(cache.prepare).toHaveBeenCalledWith(source, 512);
        expect(cache.save).toHaveBeenCalledWith(thumbKey, thumb);
        expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:original');
        cache.read.mockResolvedValue('blob:stored-thumbnail'); cache.prepare.mockClear(); cache.load.mockClear();
        const next = requestAndroidCachedCover(url, signal());
        await vi.advanceTimersByTimeAsync(32);
        await expect(next).resolves.toBe('blob:stored-thumbnail');
        expect(cache.prepare).not.toHaveBeenCalled(); expect(cache.load).not.toHaveBeenCalled();
    });
    it('已有离线歌曲封面直接供缩图使用，不额外向远端取原图', async () => {
        cache.song.mockResolvedValue('blob:offline-original');
        const track = { id: 1, name: '本地测试缓存' } as never;
        const result = requestAndroidCachedCover(url, signal(), track);
        await vi.advanceTimersByTimeAsync(64);
        await expect(result).resolves.toBe('blob:thumbnail');
        expect(cache.song).toHaveBeenCalledWith(track); expect(cache.load).not.toHaveBeenCalled();
        expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:offline-original');
    });
    it('在途原图完成时已经拖动，则停稳前不启动缩图；取消会释放原图', async () => {
        let finish!: (url: string) => void;
        cache.load.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
        const result = requestAndroidCachedCover(url, signal());
        await vi.advanceTimersByTimeAsync(16);
        markAndroidLibraryMotion(owner); finish('blob:late-original');
        await vi.advanceTimersByTimeAsync(32);
        expect(cache.prepare).not.toHaveBeenCalled();
        controllers[0].abort();
        await vi.advanceTimersByTimeAsync(32);
        await expect(result).resolves.toBeNull();
        expect(cache.save).not.toHaveBeenCalled();
        expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:late-original');
    });
    it('缩图失败保留可显示的原封面，未验证的格式也不改变内容', async () => {
        cache.prepare.mockRejectedValueOnce(new Error('fixture encoder unavailable'));
        const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const first = requestAndroidCachedCover(url, signal());
        await vi.advanceTimersByTimeAsync(64);
        await expect(first).resolves.toBe('blob:original');
        expect(cache.save).not.toHaveBeenCalled();
        expect(URL.revokeObjectURL).not.toHaveBeenCalledWith('blob:original');
        expect(warning).toHaveBeenCalled();
        source = new Blob(['animation'], { type: 'image/gif' }); cache.prepare.mockClear();
        const second = requestAndroidCachedCover(url, signal());
        await vi.advanceTimersByTimeAsync(64);
        await expect(second).resolves.toBe('blob:original');
        expect(cache.prepare).not.toHaveBeenCalled();
    });
    it('缩图缓存读写失败也保留原图，不能因优化让已有封面消失', async () => {
        cache.read.mockRejectedValueOnce(new Error('fixture read failure'));
        cache.save.mockRejectedValueOnce(new Error('fixture write failure'));
        const result = requestAndroidCachedCover(url, signal());
        await vi.advanceTimersByTimeAsync(64);
        await expect(result).resolves.toBe('blob:original');
        expect(URL.revokeObjectURL).not.toHaveBeenCalledWith('blob:original');
    });
});
