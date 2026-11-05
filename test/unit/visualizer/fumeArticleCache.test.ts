// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { motionValue } from 'framer-motion';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_THEME } from '../../../src/services/baseThemes';
import { DEFAULT_FUME_TUNING, type Line } from '../../../src/types';
import type { VisualizerSharedProps } from '../../../src/components/visualizer/definition';
import type { FumeArticleLayout } from '../../../src/components/visualizer/fume/fumeTypes';

// 挂载真实 Fume 和文章生成器，只替换画布绘制与分片调度，直接观察私有缓存返回的文章时标。
const live = vi.hoisted(() => ({ article: null as FumeArticleLayout | null, runs: vi.fn() }));
vi.mock('../../../src/components/visualizer/VisualizerShell', () => ({ default: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('../../../src/components/visualizer/VisualizerSubtitleOverlay', () => ({ default: () => null }));
vi.mock('../../../src/components/visualizer/fume/useFumeCanvasStage', () => ({
    useFumeCanvasStage: (_canvas: unknown, scene: { article: FumeArticleLayout | null }) => { live.article = scene.article; },
}));
vi.mock('../../../src/components/visualizer/fume/fumeArticleLayout', async importOriginal => {
    const actual = await importOriginal<typeof import('../../../src/components/visualizer/fume/fumeArticleLayout')>();
    return { ...actual, runLayoutInSlices: (steps: Generator<void, FumeArticleLayout | null>, done: (article: FumeArticleLayout | null) => void) => {
        live.runs();
        let step = steps.next();
        while (!step.done) step = steps.next();
        done(step.value);
        return () => undefined;
    } };
});
import VisualizerFume from '../../../src/components/visualizer/fume/VisualizerFume';

let root: Root | undefined;
beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    live.article = null;
    live.runs.mockClear();
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => window.setTimeout(() => callback(0), 0));
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => window.clearTimeout(id));
    vi.stubGlobal('ResizeObserver', class {
        constructor(private callback: ResizeObserverCallback) {}
        observe() { this.callback([{ contentRect: { width: 1280, height: 720 } }] as ResizeObserverEntry[], this as unknown as ResizeObserver); }
        disconnect() {}
    });
    const context: Pick<CanvasRenderingContext2D, 'font' | 'measureText'> = { font: '16px sans-serif', measureText(text: string): TextMetrics {
        const fontPx = Number(this.font.match(/([\d.]+)px/)?.[1] ?? 16);
        const width = Array.from(text).length * fontPx * 0.6;
        return { width, actualBoundingBoxLeft: 0, actualBoundingBoxRight: width,
            actualBoundingBoxAscent: fontPx, actualBoundingBoxDescent: 0, fontBoundingBoxAscent: fontPx,
            fontBoundingBoxDescent: 0, emHeightAscent: fontPx, emHeightDescent: 0,
            hangingBaseline: fontPx, alphabeticBaseline: 0, ideographicBaseline: 0 };
    } };
    // 限定实际使用的 2D 重载，测量桩不冒充 WebGPU 上下文。
    const canvasPrototype: { getContext(contextId: '2d'): CanvasRenderingContext2D | null } = HTMLCanvasElement.prototype;
    vi.spyOn(canvasPrototype, 'getContext').mockReturnValue(context as CanvasRenderingContext2D);
});
afterEach(async () => {
    await act(async () => root?.unmount());
    root = undefined;
    document.body.textContent = '';
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

const makeProps = (name: string, line: Line): VisualizerSharedProps => ({
    currentTime: motionValue(3), currentLineIndex: 0, lines: [line],
    theme: { ...DEFAULT_THEME, name }, audioPower: motionValue(0),
    audioBands: { bass: motionValue(0), lowMid: motionValue(0), mid: motionValue(0), vocal: motionValue(0), treble: motionValue(0) },
});
const render = async (props: VisualizerSharedProps) => {
    if (!root) root = createRoot(document.body.appendChild(document.createElement('div')));
    await act(async () => root!.render(React.createElement(VisualizerFume, props)));
    await act(async () => vi.advanceTimersByTime(200));
    expect(live.article).not.toBeNull();
    return live.article!;
};

describe('Fume 文章缓存逐字时标', () => {
    it('同文本和行边界的词时标变化后更新真实 block.line 与 wordRanges', async () => {
        const line: Line = { fullText: '歌词', startTime: 2, endTime: 5, words: [{ text: '歌词', startTime: 2, endTime: 4 }] };
        const props = makeProps('fume-word-cache-regression', line);
        const original = await render(props);
        expect(original.blocks[0].wordRanges[0].word).toBe(line.words[0]);
        const revisedLine = { ...line, words: [{ ...line.words[0], startTime: 3, endTime: 4.5 }] };
        const updated = await render({ ...props, lines: [revisedLine] });
        expect(updated.blocks[0].line).toBe(revisedLine);
        expect(updated.blocks[0].wordRanges[0].word).toBe(revisedLine.words[0]);
        expect(updated.blocks[0].wordRanges[0].graphemeTimings).toEqual([
            { char: '歌', startTime: 3, endTime: 3.75 }, { char: '词', startTime: 3.75, endTime: 4.5 },
        ]);
        expect(live.runs).toHaveBeenCalledTimes(2);
    });

    it('词文本和边界不变、仅音节变化时重建真实打印时标', async () => {
        const line: Line = { fullText: '歌词', startTime: 2, endTime: 4, words: [{ text: '歌词', startTime: 2, endTime: 4, syllables: [
            { text: '歌', startTime: 2, endTime: 2.5 }, { text: '词', startTime: 2.5, endTime: 4 },
        ] }] };
        const props = makeProps('fume-syllable-cache-regression', line);
        await render(props);
        const revisedLine: Line = { ...line, words: [{ ...line.words[0], syllables: [
            { text: '歌', startTime: 2, endTime: 3.5 }, { text: '词', startTime: 3.5, endTime: 4 },
        ] }] };
        const updated = await render({ ...props, lines: [revisedLine] });
        expect(updated.blocks[0].line).toBe(revisedLine);
        expect(updated.blocks[0].wordRanges[0].graphemeTimings).toEqual([
            { char: '歌', startTime: 2, endTime: 3.5 }, { char: '词', startTime: 3.5, endTime: 4 },
        ]);
        expect(live.runs).toHaveBeenCalledTimes(2);
    });

    it('颜色、时钟、暂停和画面动效变化保留文章，主题名作为布局种子变化时重建', async () => {
        const line: Line = { fullText: '边界', startTime: 2, endTime: 4, words: [{ text: '边界', startTime: 2, endTime: 4 }] };
        const props = makeProps('fume-runtime-cache-boundary', line);
        const original = await render(props);
        await act(async () => { props.currentTime.set(3.5); props.audioPower.set(0.8); });
        const changed = { ...props, paused: true, theme: { ...props.theme, primaryColor: '#123456', accentColor: '#abcdef' },
            fumeTuning: { ...DEFAULT_FUME_TUNING, cameraSpeed: 1.5, glowIntensity: 0.3, textHoldRatio: 0.2 } };
        expect(await render(changed)).toBe(original);
        expect(live.runs).toHaveBeenCalledTimes(1);
        expect(await render({ ...changed, theme: { ...changed.theme, name: 'fume-runtime-cache-boundary-new-seed' } })).not.toBe(original);
        expect(live.runs).toHaveBeenCalledTimes(2);
    });
});
