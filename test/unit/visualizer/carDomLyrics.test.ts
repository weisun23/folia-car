// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { motionValue } from 'framer-motion';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_THEME } from '../../../src/services/baseThemes';
import { DEFAULT_CLADDAGH_TUNING, DEFAULT_MONET_TUNING, DEFAULT_PARTITA_TUNING, DEFAULT_TILT_TUNING, type Line } from '../../../src/types';
import type { VisualizerSharedProps } from '../../../src/components/visualizer/definition';
import type { GlowWordProps } from '../../../src/components/visualizer/GlowWord';
import type { WordLayoutConfig } from '../../../src/components/visualizer/partita/partitaLayout';
import { parseQRC } from '../../../src/utils/lyrics/parserCore';

// 挂载真实布局组件；仅把动效最终值同步落入 DOM，避免用计时器等待动画来判断旧核尺寸。
const native = vi.hoisted(() => ({ isAndroidCar: vi.fn(() => true), word: vi.fn<(props: GlowWordProps<WordLayoutConfig>) => void>() }));
vi.mock('../../../src/android/nativeBridge', () => native);
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('framer-motion', async importOriginal => {
    const actual = await importOriginal<typeof import('framer-motion')>();
    const element = React.forwardRef<HTMLDivElement, Record<string, unknown>>(({ children, className, style, animate }, ref) => React.createElement('div', { ref, className, style: { ...style as React.CSSProperties, ...(typeof animate === 'object' && animate !== null && 'opacity' in animate ? { opacity: (animate as { opacity: number }).opacity } : {}) } }, children as React.ReactNode));
    return { ...actual, motion: new Proxy({}, { get: () => element }), AnimatePresence: ({ children }: { children: React.ReactNode }) => children };
});
vi.mock('../../../src/components/visualizer/VisualizerShell', () => ({ default: React.forwardRef<HTMLDivElement, { children: React.ReactNode }>(({ children }, ref) => React.createElement('section', { ref }, children)) }));
vi.mock('../../../src/components/visualizer/VisualizerSubtitleOverlay', () => ({ default: ({ translationFontSize, upcomingFontSize }: { translationFontSize: string; upcomingFontSize: string }) => React.createElement('aside', null, React.createElement('span', { style: { fontSize: translationFontSize } }, '译文'), React.createElement('span', { style: { fontSize: upcomingFontSize } }, '下一句')) }));
vi.mock('../../../src/components/visualizer/GlowWord', () => ({
    GlowWord: (input: GlowWordProps<WordLayoutConfig>) => {
        native.word(input);
        return React.createElement('span', { style: { fontSize: input.fontSize } }, input.word.text);
    },
}));
vi.mock('../../../src/components/visualizer/monet/MonetFloatingDecor', () => ({ default: () => null }));
vi.mock('../../../src/components/visualizer/monet/AudioOverlay', () => ({ default: () => null }));
vi.mock('../../../src/components/visualizer/monet/MonetPortraitImage', () => ({ default: () => null }));
vi.mock('../../../src/components/visualizer/fume/useFumeCanvasStage', () => ({ useFumeCanvasStage: () => undefined }));
vi.mock('@chenglou/pretext', () => ({ prepareWithSegments: (text: string) => text, layoutWithLines: (text: string) => ({ lines: [{ width: text.length * 60 }] }) }));
import VisualizerPartita from '../../../src/components/visualizer/partita/VisualizerPartita';
import { PartitaChunk } from '../../../src/components/visualizer/partita/PartitaChunk';
import VisualizerTilt from '../../../src/components/visualizer/tilt/VisualizerTilt';
import VisualizerStill from '../../../src/components/visualizer/still/VisualizerStill';
import VisualizerMonet from '../../../src/components/visualizer/monet/VisualizerMonet';
import MonetLyricsRail from '../../../src/components/visualizer/monet/MonetLyricsRail';
import { resolveSubtitleFontSizes } from '../../../src/components/visualizer/subtitleFontSizes';
import { resolveGlowWordRenderProfile } from '../../../src/components/visualizer/glowWordTiming';
import { getOrBuildPartitaLayout, type PartitaSequentialLayout } from '../../../src/components/visualizer/partita/partitaLayout';
import VisualizerFume from '../../../src/components/visualizer/fume/VisualizerFume';
import VisualizerCladdagh from '../../../src/components/visualizer/claddagh/VisualizerCladdagh';
import VisualizerCadenza from '../../../src/components/visualizer/cadenza/VisualizerCadenza';
import { buildWordGraphemeTimings } from '../../../src/utils/lyrics/graphemeTiming';

let root: Root | undefined;
let host: HTMLDivElement;
const line: Line = { fullText: '歌词', startTime: 2, endTime: 4, words: [{ text: '歌词', startTime: 2, endTime: 4 }], translation: '翻译' };
const props = (): VisualizerSharedProps => ({ currentTime: motionValue(3), currentLineIndex: 0, lines: [line], theme: DEFAULT_THEME, audioPower: motionValue(0), audioBands: { bass: motionValue(0), lowMid: motionValue(0), mid: motionValue(0), vocal: motionValue(0), treble: motionValue(0) } });
const resize = (width: number, height = 720) => { Object.defineProperty(window, 'innerWidth', { configurable: true, value: width }); Object.defineProperty(window, 'innerHeight', { configurable: true, value: height }); window.dispatchEvent(new Event('resize')); };
const mount = async (element: React.ReactNode) => { host = document.body.appendChild(document.createElement('div')); root = createRoot(host); await act(async () => root!.render(element)); };
beforeAll(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => { native.isAndroidCar.mockReturnValue(true); vi.stubGlobal('CSS', { supports: () => false }); resize(1280); });
afterEach(async () => { await act(async () => root?.unmount()); root = undefined; document.body.textContent = ''; vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('车机旧核 DOM 歌词', () => {
    it.each([0, 3, 6])('Partita chunk 在时钟 %s 挂载时直接采用当前粗粒度状态', async time => {
        await mount(React.createElement(PartitaChunk, { chunkWords: line.words, displayWords: line.words, config: { id: 'chunk', x: 0, y: 0, rotate: 0, scale: 1, marginBottom: '0', alignSelf: 'auto', passedRotate: 0 }, guideIndex: 0, currentTime: motionValue(time), theme: DEFAULT_THEME, layoutVariants: {}, bodyVariants: {}, baseColor: '#fff', renderProfile: resolveGlowWordRenderProfile(line)!, showGuideLines: false, fontSize: '70px' }));
        expect((host.firstElementChild as HTMLElement).style.opacity).toBe(time < 2 ? '0' : '1');
    });

    it('Partita 主歌词与字幕在旧核提供可解析字号，窗口改变时更新', async () => {
        await mount(React.createElement(VisualizerPartita, props()));
        const glyph = host.querySelector('span')!;
        expect(glyph.style.fontSize).toBe('70.4px');
        expect(host.querySelector('aside span')?.getAttribute('style')).toContain('font-size: 19.2px');
        await act(async () => resize(640));
        expect(glyph.style.fontSize).toBe('40px');
    });

    it('Partita 短窗 QRC 在 3 秒交界时，已唱和同时高亮的相邻汉字均有足够排版空间', async () => {
        resize(1280, 400);
        const text = '晨光点亮安静小路';
        const qrc = '[0,8000]' + Array.from(text, (char, index) => `${char}(${index * 1000},1000)`).join('');
        const input = { ...props(), lines: parseQRC(qrc).lines };
        native.word.mockClear();
        await mount(React.createElement(VisualizerPartita, input));
        const words = native.word.mock.calls.map(([word]) => word);
        expect(words.map(item => item.word.text).join('')).toBe(text);
        // 使用共享动画实际给出的终态，按整字宽和 1.22 倍行高取旋转后的水平投影。
        const horizontal = ({ layoutVariants, config, fontSize }: GlowWordProps<WordLayoutConfig>, status: 'passed' | 'active') => {
            const variant = layoutVariants[status];
            if (typeof variant !== 'function') throw new Error('缺少逐词动效');
            const pose = variant({ config }, {}, {}) as { scale: number; rotate: number; x: number };
            const angle = Math.abs(pose.rotate * Math.PI / 180);
            const half = parseFloat(fontSize) * pose.scale * (Math.cos(angle) + 1.22 * Math.sin(angle)) / 2;
            return { left: pose.x - half, right: pose.x + half };
        };
        for (const [index, status] of [[0, 'passed'], [2, 'active']] as const) {
            const first = horizontal(words[index], status);
            const next = horizontal(words[index + 1], status);
            const advance = parseFloat(words[index].fontSize) + parseFloat(String(words[index].layoutStyle.marginRight)) * 16;
            expect(first.right).toBeLessThan(advance + next.left);
        }
    });

    it('Partita 下一句预热只构建一次布局键，窗口、主题和布局参数改变后重新预热', async () => {
        let reads = 0;
        const upcoming: Line = {
            get fullText() { reads += 1; return '下一句'; },
            startTime: 4.2, endTime: 6, words: [{ text: '下一句', startTime: 4.2, endTime: 6 }],
        };
        const input = { ...props(), lines: [line, upcoming] };
        await mount(React.createElement(VisualizerPartita, input));
        const before = reads;
        input.currentTime.set(3.01);
        const warmed = reads;
        expect(warmed).toBeGreaterThan(before);
        for (let tick = 1; tick <= 60; tick++) input.currentTime.set(3.01 + tick / 100);
        expect(reads).toBe(warmed);

        await act(async () => resize(1280, 960));
        input.currentTime.set(3.7);
        const resized = reads;
        expect(resized).toBeGreaterThan(warmed);
        const theme = { ...DEFAULT_THEME, animationIntensity: 'chaotic' as const };
        await act(async () => root!.render(React.createElement(VisualizerPartita, { ...input, theme })));
        input.currentTime.set(3.8);
        const themed = reads;
        expect(themed).toBeGreaterThan(resized);
        const partitaTuning = { ...DEFAULT_PARTITA_TUNING, staggerMin: 90, staggerMax: 90 };
        await act(async () => root!.render(React.createElement(VisualizerPartita, { ...input, theme, partitaTuning })));
        input.currentTime.set(3.9);
        expect(reads).toBeGreaterThan(themed);
    });

    it.each([0, 1])('Tilt 水平/倾斜概率 %s 在旧核保持正文尺寸并响应窗口变化', async probability => {
        await mount(React.createElement(VisualizerTilt, { ...props(), tiltTuning: { ...DEFAULT_TILT_TUNING, splitProbability: 0, tiltStyleProbability: probability } }));
        const text = [...host.querySelectorAll<HTMLElement>('div')].find(node => node.style.fontSize)!;
        expect(text.style.fontSize).toBe('88px');
        await act(async () => resize(640));
        expect(text.style.fontSize).toBe('50px');
    });

    it('Monet 绝对定位歌词栏在旧核具有实际高度且响应窗口高度', async () => {
        await mount(React.createElement(MonetLyricsRail, { entries: [], lines: [], currentLineIndex: -1, currentTime: motionValue(0), theme: DEFAULT_THEME, lyricFontPx: 35, inactiveFontPx: 25, translationFontPx: 18, fontStack: 'sans-serif', keywordColoringEnabled: false, emptyText: '等待' }));
        const rail = host.firstElementChild as HTMLElement;
        expect(rail.style.height).toBe('374.4px');
        expect((rail.firstElementChild as HTMLElement).style.fontSize).toBe('51.2px');
        await act(async () => resize(1280, 400));
        expect(rail.style.height).toBe('280px');
        await act(async () => resize(1280, 2000));
        expect(rail.style.height).toBe('520px');
    });

    it('Monet 海报列和标题在旧核提供可解析尺寸', async () => {
        await mount(React.createElement(VisualizerMonet, { ...props(), lines: [], currentLineIndex: -1, monetTuning: { ...DEFAULT_MONET_TUNING, portraitStyle: 'square' }, songTitle: '曲名' }));
        const portrait = host.querySelector<HTMLElement>('.md\\:flex')!;
        expect(portrait.style.flexBasis).toBe('358.4px');
        expect((portrait.firstElementChild as HTMLElement).style.maxWidth).toBe('332.8px');
        const title = [...host.querySelectorAll<HTMLElement>('div')].find(node => node.textContent === '曲名' && node.className.includes('line-clamp'))!;
        expect(title.style.fontSize).toBe('42.24px');
        expect(title.style.textShadow).toBe('');
        expect(title.parentElement!.style.filter).toContain('drop-shadow(0 14px 18px');
        expect(title.closest<HTMLElement>('[style*="max-width"]')!.style.maxWidth).toBe('calc(100% - 68.92928px)');
    });

    it('Still 在不支持独立 scale 的旧核保留字号倍率', async () => {
        await mount(React.createElement(VisualizerStill, { ...props(), lyricsFontScale: 1.5, subtitleFontScale: 1.2 }));
        const lyric = [...host.querySelectorAll<HTMLElement>('div')].find(node => node.textContent === '歌词')!;
        const translation = [...host.querySelectorAll<HTMLElement>('div')].find(node => node.textContent === '翻译')!;
        expect(lyric.style.transform).toBe('scale(1.5)');
        expect(translation.style.transform).toBe('scale(1.7999999999999998)');
    });

    it('共享字幕在旧核兜底并保留现代内核和网页的 clamp', () => {
        expect(resolveSubtitleFontSizes()).toEqual({ translationFontSize: '20px', upcomingFontSize: '16px' });
        vi.stubGlobal('CSS', { supports: () => true });
        expect(resolveSubtitleFontSizes().translationFontSize).toBe('clamp(1.125rem, 2.600vw, 1.250rem)');
        native.isAndroidCar.mockReturnValue(false);
        vi.stubGlobal('CSS', { supports: () => false });
        expect(resolveSubtitleFontSizes().upcomingFontSize).toBe('clamp(0.875rem, 2.000vw, 1.000rem)');
    });

    it('Partita 缓存复用相同输入，但逐词时间更新后不复用旧 chunk 时标', () => {
        const cache = new Map<string, PartitaSequentialLayout>();
        const original = getOrBuildPartitaLayout(cache, line, DEFAULT_THEME, 720, DEFAULT_PARTITA_TUNING);
        expect(getOrBuildPartitaLayout(cache, line, DEFAULT_THEME, 720, DEFAULT_PARTITA_TUNING)).toBe(original);
        const revisedLine = { ...line, words: [{ ...line.words[0], startTime: 3, endTime: 3.5 }] };
        const updated = getOrBuildPartitaLayout(cache, revisedLine, DEFAULT_THEME, 720, DEFAULT_PARTITA_TUNING);
        expect(updated.columns.flatMap(column => column.words).flatMap(chunk => chunk.chunkWords).map(word => [word.startTime, word.endTime])).toEqual([[3, 3.5]]);
        expect(updated).not.toBe(original);
        expect(getOrBuildPartitaLayout(cache, revisedLine, DEFAULT_THEME, 960, DEFAULT_PARTITA_TUNING)).not.toBe(updated);
    });

    it('Partita 词文本和词边界不变、仅音节更新后，GlowWord 收到新的逐字时标', () => {
        const cache = new Map<string, PartitaSequentialLayout>();
        const originalLine: Line = { ...line, words: [{ ...line.words[0], syllables: [
            { text: '歌', startTime: 2, endTime: 2.5 }, { text: '词', startTime: 2.5, endTime: 4 },
        ] }] };
        const revisedLine: Line = { ...line, words: [{ ...line.words[0], syllables: [
            { text: '歌', startTime: 2, endTime: 3.5 }, { text: '词', startTime: 3.5, endTime: 4 },
        ] }] };
        const original = getOrBuildPartitaLayout(cache, originalLine, DEFAULT_THEME, 720, DEFAULT_PARTITA_TUNING);
        const updated = getOrBuildPartitaLayout(cache, revisedLine, DEFAULT_THEME, 720, DEFAULT_PARTITA_TUNING);
        // 使用 PartitaChunk 交给 GlowWord 的真实 displayWords，验证动画消费端看见的新音节边界。
        const displayedWords = updated.columns.flatMap(column => column.words).flatMap(chunk => chunk.displayWords);
        expect(displayedWords.flatMap(word => buildWordGraphemeTimings(word))).toEqual([
            { char: '歌', startTime: 2, endTime: 3.5 }, { char: '词', startTime: 3.5, endTime: 4 },
        ]);
        expect(updated).not.toBe(original);
        expect(getOrBuildPartitaLayout(cache, revisedLine, DEFAULT_THEME, 720, DEFAULT_PARTITA_TUNING)).toBe(updated);
    });

    it.each([
        ['Fume', VisualizerFume, ['19.2px', '16px'], ['16.8px', '14px']],
        ['Claddagh', VisualizerCladdagh, ['23.2px', '19.2px'], ['17.6px', '15.2px']],
    ] as const)('%s 原字号字幕在旧核可解析并通过现有尺寸观察响应窗口变化', async (_name, Component, initial, narrow) => {
        const callbacks: ResizeObserverCallback[] = [];
        vi.stubGlobal('ResizeObserver', class { constructor(callback: ResizeObserverCallback) { callbacks.push(callback); } observe() {} disconnect() {} });
        await mount(React.createElement(Component, { ...props(), lines: [], currentLineIndex: -1, claddaghTuning: { ...DEFAULT_CLADDAGH_TUNING, showAxisLine: false } }));
        const subtitleSizes = () => [...host.querySelectorAll<HTMLElement>('aside span')].map(node => node.style.fontSize);
        expect(subtitleSizes()).toEqual(initial);
        await act(async () => {
            resize(640);
            for (const callback of callbacks) callback([{ contentRect: { width: 640, height: 720 } }] as ResizeObserverEntry[], {} as ResizeObserver);
        });
        expect(subtitleSizes()).toEqual(narrow);
    });

    it('Cadenza 等待文案在旧核提供正文大小并复用已有尺寸观察更新', async () => {
        const callbacks: ResizeObserverCallback[] = [];
        vi.stubGlobal('ResizeObserver', class { constructor(callback: ResizeObserverCallback) { callbacks.push(callback); } observe() {} disconnect() {} });
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
        await mount(React.createElement(VisualizerCadenza, { ...props(), lines: [], currentLineIndex: -1 }));
        const waiting = [...host.querySelectorAll<HTMLElement>('div')].find(node => node.textContent === 'ui.waitingForMusic' && node.style.fontSize)!;
        expect(waiting.style.fontSize).toBe('36px');
        await act(async () => {
            resize(640);
            for (const callback of callbacks) callback([{ contentRect: { width: 640, height: 720 } }] as ResizeObserverEntry[], {} as ResizeObserver);
        });
        expect(waiting.style.fontSize).toBe('24px');
    });

    it.each([true, false])('现代 CSS 或非车机保留原字号与独立 scale（现代 CSS=%s）', async modernCss => {
        native.isAndroidCar.mockReturnValue(modernCss);
        vi.stubGlobal('CSS', { supports: () => modernCss });
        await mount(React.createElement(VisualizerPartita, props()));
        expect(host.querySelector('span')!.style.fontSize).toBe('clamp(2.500rem, 5.500vw, 4.500rem)');
        await act(async () => root!.render(React.createElement(VisualizerStill, { ...props(), lyricsFontScale: 1.5 })));
        const lyric = [...host.querySelectorAll<HTMLElement>('div')].find(node => node.textContent === '歌词')!;
        expect(lyric.style.scale).toBe('1.5');
        expect(lyric.style.transform).toBe('');
        await act(async () => root!.render(React.createElement(MonetLyricsRail, { entries: [], lines: [], currentLineIndex: -1, currentTime: motionValue(0), theme: DEFAULT_THEME, lyricFontPx: 35, inactiveFontPx: 25, translationFontPx: 18, fontStack: 'sans-serif', keywordColoringEnabled: false, emptyText: '等待' })));
        expect((host.firstElementChild as HTMLElement).style.height).toBe('clamp(280px, 52vh, 520px)');
    });
});
