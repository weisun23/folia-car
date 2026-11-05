// @vitest-environment jsdom
import React, { act, forwardRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { motionValue } from 'framer-motion';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import VisualizerCadenza from '@/components/visualizer/cadenza/VisualizerCadenza';
import * as preparedState from '@/components/visualizer/cadenza/cadenzaPreparedState';
import { DEFAULT_THEME } from '@/services/baseThemes';
import type { Line } from '@/types';
import type { VisualizerSharedProps } from '@/components/visualizer/definition';

// 挂载真实 Cadenza 准备与绘制路径，隔离背景和字幕，复现时标误命中及长歌缓存不淘汰。
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/components/visualizer/VisualizerShell', () => ({
    default: forwardRef<HTMLDivElement, { children: React.ReactNode }>(({ children }, ref) => React.createElement('div', { ref }, children)),
}));
vi.mock('@/components/visualizer/VisualizerSubtitleOverlay', () => ({ default: () => null }));

let root: Root;
let host: HTMLDivElement;
let props: VisualizerSharedProps;

const makeLine = (index = 0): Line => ({ fullText: '测试', startTime: index * 4, endTime: index * 4 + 4,
    words: [{ text: '测试', startTime: index * 4 + 0.2, endTime: index * 4 + 0.8 }] });
const render = (lines: Line[], currentLineIndex: number, seed: string = 'song') => {
    act(() => root.render(React.createElement(VisualizerCadenza, { ...props, lines, currentLineIndex, seed })));
};
const bodyOpacity = () => Number(host.querySelector<HTMLSpanElement>('[aria-hidden="true"] > div > span')?.style.opacity ?? 0);

beforeEach(() => {
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    props = { currentTime: motionValue(1.5), currentLineIndex: 0, lines: [], theme: DEFAULT_THEME,
        audioPower: motionValue(0), audioBands: { bass: motionValue(0), lowMid: motionValue(0), mid: motionValue(0), vocal: motionValue(0), treble: motionValue(0) } };
    vi.stubGlobal('ResizeObserver', class implements ResizeObserver {
        constructor(private callback: ResizeObserverCallback) {}
        observe(target: Element) {
            const size = [{ blockSize: 450, inlineSize: 800 }];
            this.callback([{ target, contentRect: new DOMRectReadOnly(0, 0, 800, 450), borderBoxSize: size, contentBoxSize: size, devicePixelContentBoxSize: size }], this);
        }
        unobserve() {}
        disconnect() {}
    });
    vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
    // 只替换本测试使用的 2D 重载，避免将 2D 测量桩误声明为 WebGPU 上下文。
    const canvasPrototype: { getContext(contextId: '2d'): CanvasRenderingContext2D | null } = HTMLCanvasElement.prototype;
    const context: Pick<CanvasRenderingContext2D, 'measureText' | 'setTransform' | 'clearRect'> = {
        measureText: (text: string): TextMetrics => ({ width: Array.from(text).length * 20, actualBoundingBoxAscent: 20,
            actualBoundingBoxDescent: 0, actualBoundingBoxLeft: 0, actualBoundingBoxRight: Array.from(text).length * 20,
            fontBoundingBoxAscent: 20, fontBoundingBoxDescent: 0, emHeightAscent: 20, emHeightDescent: 0,
            hangingBaseline: 20, alphabeticBaseline: 0, ideographicBaseline: 0 }),
        setTransform() {}, clearRect() {},
    };
    vi.spyOn(canvasPrototype, 'getContext').mockReturnValue(context as CanvasRenderingContext2D);
});

afterEach(() => { act(() => root.unmount()); document.body.textContent = ''; vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('Cadenza 准备态缓存', () => {
    it('同一歌词文本和词数更新时标后，尚未开唱的词回到淡出而非继续增强', () => {
        const original = makeLine();
        const updated = { ...original, words: [{ text: '测试', startTime: 2.4, endTime: 2.9 }] };
        render([original], 0);
        const before = bodyOpacity();
        expect(before).toBeGreaterThan(0);
        render([updated], 0);
        expect(bodyOpacity()).toBeLessThan(before);
    });

    it('同一份歌词中时长文本一致的两个行对象仍使用各自的词时标', () => {
        const original = makeLine();
        const updated = { ...original, words: [{ text: '测试', startTime: 2.4, endTime: 2.9 }] };
        const lines = [original, updated];
        render(lines, 0);
        const before = bodyOpacity();
        render(lines, 1);
        expect(bodyOpacity()).toBeLessThan(before);
    });

    it.each(['seed', 'lines'] as const)('切换歌曲作用域 %s 后重新准备，避免旧曲准备态继续驻留', scope => {
        const build = vi.spyOn(preparedState, 'buildPreparedState');
        const lines = [makeLine()];
        render(lines, 0);
        const builds = build.mock.calls.length;
        render(scope === 'lines' ? [...lines] : lines, 0, scope === 'seed' ? 'next-song' : 'song');
        expect(build.mock.calls.length).toBeGreaterThan(builds);
    });

    it('长歌逐行播放后淘汰旧准备态，再回到旧行时按原数据重建', () => {
        const build = vi.spyOn(preparedState, 'buildPreparedState');
        const lines = Array.from({ length: 40 }, (_, index) => makeLine(index));
        for (let index = 0; index < lines.length; index += 1) render(lines, index);
        const firstBuilds = build.mock.calls.filter(([line]) => line === lines[0]).length;
        render(lines, 0);
        expect(build.mock.calls.filter(([line]) => line === lines[0])).toHaveLength(firstBuilds + 1);
    });

    it('正常进入已预热的下一行时复用准备态', () => {
        const build = vi.spyOn(preparedState, 'buildPreparedState');
        const lines = [makeLine(), makeLine(1)];
        render(lines, 0);
        const builds = build.mock.calls.filter(([line, context]) => line === lines[1] && context.viewport.width > 0).length;
        render(lines, 1);
        expect(build.mock.calls.filter(([line, context]) => line === lines[1] && context.viewport.width > 0)).toHaveLength(builds);
        expect(builds).toBe(1);
    });
});
