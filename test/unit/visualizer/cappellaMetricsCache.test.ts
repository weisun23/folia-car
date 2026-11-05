import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getOrBuildBubbleMetrics } from '@/components/visualizer/cappella/cappellaBubbleMetrics';
import type { PreparedBubbleMetrics } from '@/components/visualizer/cappella/cappellaTypes';
import { DEFAULT_THEME } from '@/services/baseThemes';
import type { Line, Theme } from '@/types';

// 只替换平台字体测量，实际字符时间表和缓存路径用于核验跨歌曲误命中与重复构建。
const measure = vi.hoisted(() => ({ prepare: vi.fn((text: string) => ({ text })) }));
vi.mock('@chenglou/pretext', () => ({ prepareWithSegments: measure.prepare, layoutWithLines: ({ text }: { text: string }) => ({ lines: [{ width: text.length * 10 }] }) }));
const first: Line = { startTime: 1, endTime: 5, fullText: 'I go', words: [{ text: 'I', startTime: 1, endTime: 2 }, { text: 'go', startTime: 2, endTime: 5 }] };
const build = (cache: Map<string, PreparedBubbleMetrics>, line: Line, theme: Theme = DEFAULT_THEME) => getOrBuildBubbleMetrics(cache, { line, theme, fontSize: 18, lineHeightPx: 26, maxTextWidth: 320, paddingX: 8, paddingY: 8 });
beforeEach(() => measure.prepare.mockClear());

describe('Cappella 歌词测量缓存身份', () => {
    it('相同时间与词数的另一首歌使用自己的完整文字', () => {
        const cache = new Map<string, PreparedBubbleMetrics>();
        const previous = build(cache, first);
        const next = build(cache, { ...first, fullText: 'Please stay', words: [{ text: 'Please', startTime: 1, endTime: 3 }, { text: 'stay', startTime: 3, endTime: 5 }] });
        expect(next).not.toBe(previous);
        expect(next.characters.join('')).toBe('Please stay');
        expect(next.sizes).toHaveLength(12);
    });

    it('文字不变但词时标补全后重新生成出现时间', () => {
        const cache = new Map<string, PreparedBubbleMetrics>();
        const previous = build(cache, first);
        const next = build(cache, { ...first, words: [first.words[0], { ...first.words[1], startTime: 3 }] });
        expect(next).not.toBe(previous);
        expect(previous.revealTimes[2]).toBe(2);
        expect(next.revealTimes[2]).toBe(3);
    });

    it('音节时标更新也不复用旧字素时间', () => {
        const cache = new Map<string, PreparedBubbleMetrics>();
        const line: Line = { startTime: 1, endTime: 5, fullText: '晴天', words: [{ text: '晴天', startTime: 1, endTime: 5, syllables: [{ text: '晴', startTime: 1, endTime: 2 }, { text: '天', startTime: 2, endTime: 5 }] }] };
        const previous = build(cache, line);
        const next = build(cache, { ...line, words: [{ ...line.words[0], syllables: [{ text: '晴', startTime: 1, endTime: 3 }, { text: '天', startTime: 3, endTime: 5 }] }] });
        expect(next).not.toBe(previous);
        expect(next.revealTimes[1]).toBe(3);
    });

    it('AI 仅改变名称与颜色时复用测量，避免重新测量所有文字前缀', () => {
        const cache = new Map<string, PreparedBubbleMetrics>();
        const previous = build(cache, first);
        const measured = measure.prepare.mock.calls.length;
        const next = build(cache, first, { ...DEFAULT_THEME, name: '新的 AI 配色', primaryColor: '#ff9966' });
        expect(next).toBe(previous);
        expect(measure.prepare).toHaveBeenCalledTimes(measured);
    });

    it('实际字重变化仍会重新排版，重复请求则命中缓存', () => {
        const cache = new Map<string, PreparedBubbleMetrics>();
        const previous = build(cache, first, { ...DEFAULT_THEME, fontWeight: 400 });
        const next = build(cache, first, { ...DEFAULT_THEME, fontWeight: 700 });
        expect(next).not.toBe(previous);
        expect(build(cache, first, { ...DEFAULT_THEME, fontWeight: 700 })).toBe(next);
    });
});
