import { afterEach, describe, expect, it, vi } from 'vitest';
import { settingsTokens } from '../../../src/components/modal/settings/kit/kitTheme';
import { parseColorChannels } from '../../../src/components/visualizer/colorMix';
import type { Theme } from '../../../src/types';

// 旧WebView无法解析内联color-mix，所有透明颜色须回退到同色同透明度的RGBA。
afterEach(() => vi.unstubAllGlobals());
const ALPHAS = { '--st-t2': 0.62, '--st-t3': 0.42, '--st-line': 0.08, '--st-line2': 0.16,
    '--st-fill': 0.07, '--st-fill2': 0.12, '--st-track': 0.17 };

describe('设置颜色兼容后备', () => {
    it('旧内核使用主题主色并保持每个token的透明度', () => {
        vi.stubGlobal('CSS', { supports: () => false });
        const tokens = settingsTokens(false, { primaryColor: '#123456' } as Theme) as Record<string, string>;
        for (const [key, alpha] of Object.entries(ALPHAS)) {
            expect(tokens[key]).not.toContain('color-mix');
            expect(parseColorChannels(tokens[key])).toMatchObject({ r: 18, g: 52, b: 86 });
            expect(tokens[key]).toMatch(new RegExp(`, ${alpha}\\)$`));
        }
    });

    it.each([[true, 24, 24, 27], [false, 244, 244, 245]] as const)('缺少主题且CSS.supports不存在时按明暗模式%s兜底', (daylight, r, g, b) => {
        vi.stubGlobal('CSS', undefined);
        const tokens = settingsTokens(daylight) as Record<string, string>;
        expect(parseColorChannels(tokens['--st-track'])).toMatchObject({ r, g, b });
        expect(tokens['--st-track']).toMatch(/, 0\.17\)$/);
    });

    it('支持color-mix的内核保留原有动态CSS变量token', () => {
        vi.stubGlobal('CSS', { supports: () => true });
        const tokens = settingsTokens(false) as Record<string, string>;
        expect(tokens['--st-track']).toBe('color-mix(in srgb, var(--text-primary) 17%, transparent)');
        expect(tokens['--st-fill']).toBe('color-mix(in srgb, var(--text-primary) 7%, transparent)');
    });
});
