// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { motionValue } from 'framer-motion';
import VisualizerDiorama from '@/components/visualizer/diorama/VisualizerDiorama';
import { installGlobalVisualizerFrameRateLimiter, restoreGlobalVisualizerFrameRateLimiter } from '@/utils/frameRateLimiter';
import type { VisualizerSharedProps } from '@/components/visualizer/definition';
import { FirstFrameContext } from '@/components/visualizer/styleTransition/firstFrame';

// 镜台保留真实首帧／调度代码，只替换不能在 jsdom 中创建的 GPU 场景边界。
const gpu = vi.hoisted(() => ({ render: vi.fn(), frame: null as null | ((state: unknown) => void), pending: false, mode: 'always' }));
vi.mock('@react-three/fiber', async () => {
    const React = await import('react');
    const invalidate = () => { gpu.pending = true; };
    return {
        Canvas: ({ children, frameloop = 'always' }: { children: React.ReactNode; frameloop?: string }) => {
            gpu.mode = frameloop;
            React.useEffect(() => { invalidate(); }, []);
            return React.Children.toArray(children)[0];
        },
        useFrame: (callback: (state: unknown) => void) => { gpu.frame = callback; },
        useThree: (selector: (state: unknown) => unknown) => selector({ invalidate }),
    };
});
vi.mock('@/components/visualizer/VisualizerShell', () => ({ default: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('@/components/visualizer/VisualizerSubtitleOverlay', () => ({ default: () => null }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let timestamp = 0;
let nextHandle = 1;
const frames = new Map<number, FrameRequestCallback>();
const time = motionValue(2);
const firstFrame = { claim: vi.fn(), drawn: vi.fn() };
const props = {
    currentTime: time,
    currentLineIndex: 0,
    lines: [{ startTime: 0, endTime: 20, fullText: '镜台歌词', words: [] }],
    theme: { animationIntensity: 'normal', fontStyle: 'sans' },
    audioPower: motionValue(0),
    audioBands: {},
    paused: false,
} as unknown as VisualizerSharedProps;
const show = (patch: Partial<VisualizerSharedProps> = {}) => act(() => root.render(React.createElement(FirstFrameContext.Provider, { value: firstFrame }, React.createElement(VisualizerDiorama, { ...props, ...patch }))));
/** Fiber 的 demand 合约：只有失效帧才调用场景回调，下一帧经应用的全局 RAF 限流。 */
const requestGpuFrame = () => requestAnimationFrame(() => {
    const shouldDraw = gpu.mode === 'always' || gpu.pending;
    gpu.pending = false;
    if (shouldDraw) gpu.frame?.({ gl: { compile: () => new Set(), render: gpu.render }, scene: {}, camera: {} });
    requestGpuFrame();
});
const advance = (count: number) => act(() => {
    for (let i = 0; i < count; i += 1) {
        timestamp += 1000 / 60;
        const due = [...frames.values()];
        frames.clear();
        due.forEach(callback => callback(timestamp));
    }
});

beforeEach(() => {
    timestamp = 0;
    gpu.render.mockClear();
    firstFrame.drawn.mockClear();
    gpu.pending = false;
    frames.clear();
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
        const handle = nextHandle++;
        frames.set(handle, callback);
        return handle;
    });
    vi.stubGlobal('cancelAnimationFrame', (handle: number) => { frames.delete(handle); });
    installGlobalVisualizerFrameRateLimiter(30);
    root = createRoot(document.createElement('div'));
    time.set(2);
});
afterEach(() => {
    act(() => root.unmount());
    restoreGlobalVisualizerFrameRateLimiter();
    delete (window as unknown as Record<string, unknown>).__foliaNativeRequestAnimationFrame;
    delete (window as unknown as Record<string, unknown>).__foliaNativeCancelAnimationFrame;
    vi.unstubAllGlobals();
});

describe('镜台绘制调度', () => {
    it('播放期间沿用全局 30 FPS，而暂停首帧完成后停止连续绘制', () => {
        show();
        requestGpuFrame();
        advance(60);
        expect(gpu.render.mock.calls.length).toBeGreaterThanOrEqual(29);
        expect(gpu.render.mock.calls.length).toBeLessThanOrEqual(31);
        show({ paused: true });
        advance(4);
        const pausedCount = gpu.render.mock.calls.length;
        advance(60);
        expect(gpu.render).toHaveBeenCalledTimes(pausedCount);
    });

    it('初始暂停和静态模式仍完成首帧，暂停 Seek 可刷新，恢复播放重新连续绘制', () => {
        show({ paused: true });
        requestGpuFrame();
        advance(12);
        expect(gpu.render).toHaveBeenCalledTimes(2);
        expect(firstFrame.drawn).toHaveBeenCalledTimes(1);
        act(() => time.set(10));
        advance(4);
        expect(gpu.render).toHaveBeenCalledTimes(3);
        show({ staticMode: true });
        advance(4);
        const staticCount = gpu.render.mock.calls.length;
        advance(30);
        expect(gpu.render).toHaveBeenCalledTimes(staticCount);
        act(() => time.set(12));
        advance(4);
        expect(gpu.render).toHaveBeenCalledTimes(staticCount);
        show();
        advance(12);
        expect(gpu.render.mock.calls.length).toBeGreaterThan(staticCount + 3);
    });

    it('页面隐藏停止 GPU 绘制，回到可见页面恢复，并清理时钟订阅', () => {
        show();
        requestGpuFrame();
        advance(6);
        Object.defineProperty(document, 'hidden', { configurable: true, value: true });
        act(() => document.dispatchEvent(new Event('visibilitychange')));
        const beforeHidden = gpu.render.mock.calls.length;
        advance(60);
        expect(gpu.render).toHaveBeenCalledTimes(beforeHidden);
        Object.defineProperty(document, 'hidden', { configurable: true, value: false });
        act(() => document.dispatchEvent(new Event('visibilitychange')));
        advance(6);
        expect(gpu.render.mock.calls.length).toBeGreaterThan(beforeHidden);
        show({ paused: true });
        advance(4);
        act(() => root.unmount());
        gpu.pending = false;
        act(() => time.set(18));
        expect(gpu.pending).toBe(false);
        root = createRoot(document.createElement('div'));
    });
});
