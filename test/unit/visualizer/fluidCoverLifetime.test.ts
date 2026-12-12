// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import FluidBackground from '@/components/visualizer/backgrounds/common/FluidBackground';
import { DEFAULT_THEME } from '@/services/baseThemes';

// 固定解码结果，在真实 React 生命周期下统计未关闭的封面位图，不依赖网络或动画计时。
afterEach(() => { vi.unstubAllGlobals(); });

it('反复跳过损坏的封面切回同一张图，只保留当前画面，卸载后全部关闭', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('Image', class {
        src = '';
        naturalWidth = 1024;
        naturalHeight = 1024;
        async decode() {
            if (this.src === 'broken') throw new Error('封面损坏');
        }
    });
    let created = 0;
    const close = vi.fn();
    vi.stubGlobal('createImageBitmap', async () => {
        created += 1;
        return { close };
    });
    const host = document.createElement('div');
    const root = createRoot(host);
    const show = (coverUrl: string) => act(async () => {
        root.render(createElement(FluidBackground, { coverUrl, theme: DEFAULT_THEME }));
    });
    try {
        await show('album');
        for (let index = 0; index < 64; index += 1) {
            await show('broken');
            await show('album');
        }
        expect(host.querySelectorAll('canvas')).toHaveLength(1);
        expect(created - close.mock.calls.length).toBe(1);
        for (let index = 0; index < 32; index += 1) await show(`album-${index}`);
        expect(created - close.mock.calls.length).toBe(host.querySelectorAll('canvas').length);
        expect(created - close.mock.calls.length).toBeLessThanOrEqual(2);
    } finally {
        await act(async () => root.unmount());
    }
    expect(close).toHaveBeenCalledTimes(created);
});
