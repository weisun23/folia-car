// @vitest-environment jsdom
import React, { act, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOverlayWordNodes, syncOverlayGlyphSpans } from '../../../src/components/visualizer/cadenza/cadenzaOverlayNodes';
import { useVisualizerPixiHost } from '../../../src/components/visualizer/pixi/pixiRuntimeHost';
import { FirstFrameContext } from '../../../src/components/visualizer/styleTransition/firstFrame';
import { LivePicture } from '../../../src/components/visualizer/preview/LivePicture';
import { LyricPreviewProvider } from '../../../src/components/visualizer/preview/LyricPreviewContext';
import { keepImage } from '../../../src/components/visualizer/preview/pictureImages';
import type { PreviewClock } from '../../../src/components/visualizer/preview/usePreviewClock';
import type { Theme } from '../../../src/types';

// 模拟旧 WebView 缺少 replaceChildren，直接验证逐字节点、Pixi 清理和预览副本的实际行为。
let root: Root | null;
beforeAll(() => { (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
    vi.spyOn(Element.prototype, 'replaceChildren');
    Object.defineProperty(Element.prototype, 'replaceChildren', { configurable: true, writable: true, value: undefined });
});
afterEach(async () => {
    if (root) { const mounted = root; root = null; await act(async () => mounted.unmount()); }
    document.body.textContent = '';
    vi.restoreAllMocks();
});

const mount = () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    return container;
};

describe('旧内核 visualizer DOM', () => {
    it('重建 glow 时移除旧字，重复帧保留现有节点和阴影缓存', () => {
        const nodes = createOverlayWordNodes();
        syncOverlayGlyphSpans(nodes, ['旧', '词']);
        const oldGlyph = nodes.glyphSpans[0]!;
        nodes.glyphShadows = ['shadow'];
        syncOverlayGlyphSpans(nodes, ['新']);
        expect(nodes.glow.textContent).toBe('新');
        expect(oldGlyph.parentNode).toBeNull();
        expect(nodes.glyphShadows).toEqual([]);
        const glyph = nodes.glyphSpans[0];
        syncOverlayGlyphSpans(nodes, ['新']);
        expect(nodes.glyphSpans[0]).toBe(glyph);
        syncOverlayGlyphSpans(nodes, []);
        expect(nodes.glow.childNodes).toHaveLength(0);
    });

    it.each([false, true])('卸载清空画布并取消迟到初始化（初始化未完成=%s）', async pending => {
        const container = mount();
        const destroyed: object[] = [];
        let signal: AbortSignal | undefined;
        let finish: ((runtime: object) => void) | undefined;
        const runtime = {};
        const drawn = vi.fn();
        const Fixture = () => {
            const hostRef = useRef<HTMLDivElement>(null);
            useVisualizerPixiHost({ hostRef, label: 'LegacyTest', rebuildKey: [], song: 'song', create: async (host, _song, abortSignal) => {
                signal = abortSignal;
                host.appendChild(document.createElement('canvas'));
                return pending ? new Promise<object>(resolve => { finish = resolve; }) : runtime;
            }, swap: () => {}, destroy: value => { destroyed.push(value); } });
            return React.createElement('div', { ref: hostRef });
        };
        await act(async () => root!.render(React.createElement(FirstFrameContext.Provider, { value: { claim: () => {}, drawn } }, React.createElement(Fixture))));
        const host = container.firstElementChild!;
        expect(host.querySelector('canvas')).not.toBeNull();
        await act(async () => { const mounted = root!; root = null; mounted.unmount(); });
        expect(signal?.aborted).toBe(true);
        expect(host.childNodes).toHaveLength(0);
        if (finish) await act(async () => finish!(runtime));
        expect(destroyed).toEqual([runtime]);
        expect(drawn).not.toHaveBeenCalled();
    });

    it('预览图片保留缓存原件，替换时只在画面中放入新副本', async () => {
        const container = mount();
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(160);
        vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(90);
        const image = document.createElement('div');
        image.innerHTML = '<span>旧图</span><b>第二层</b>';
        keepImage('legacy-image', image);
        const theme = { backgroundColor: '#000', primaryColor: '#fff' } as Theme;
        await act(async () => root!.render(React.createElement(LyricPreviewProvider, {
            clock: {} as PreviewClock, theme, isDaylight: false, look: {}, making: false,
            children: React.createElement(LivePicture, { imageKey: 'legacy-image', visible: true, chosen: false, active: false, glyph: null, children: () => null }),
        })));
        const shown = container.querySelector('[data-picture="image"]')!;
        expect(shown.textContent).toBe('旧图第二层');
        expect(shown.firstChild).not.toBe(image.firstChild);
        expect(image.childNodes).toHaveLength(2);
        const next = document.createElement('div');
        next.innerHTML = '<i>新图</i>';
        await act(async () => keepImage('legacy-image', next));
        expect(shown.textContent).toBe('新图');
        expect(shown.childNodes).toHaveLength(1);
        expect(next.firstChild?.textContent).toBe('新图');
    });
});
