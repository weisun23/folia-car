import { describe, expect, it, vi } from 'vitest';
import { extractThemeColorsFromPixels, loadImagePixels } from '../../../src/utils/colorExtractor';
import { hexToOklch, getHueDistance } from '../../../src/utils/themeColorMath';

// 验证主题取色的面积排序、感知色差、透明度和旧画布兼容。

type Pixel = [number, number, number, number?];

const image = (...regions: Array<[Pixel, number]>) => new Uint8ClampedArray(
    regions.flatMap(([[r, g, b, a = 255], count]) => Array.from({ length: count }, () => [r, g, b, a]).flat()),
);

const oklchHue = (color: string) => hexToOklch(color)!.h;

describe('extractThemeColorsFromPixels', () => {
    it('重复取色一致，大面积蓝色优先于不足 1% 的鲜红标志', () => {
        const pixels = image([[62, 92, 140], 1700], [[236, 232, 224], 780], [[255, 0, 40], 20]);
        const colors = extractThemeColorsFromPixels(pixels, 5);

        expect(getHueDistance(oklchHue(colors[0]), oklchHue('#3e5c8c'))).toBeLessThan(10);
        expect(getHueDistance(oklchHue(colors[0]), oklchHue('#ff0028'))).toBeGreaterThan(10);
        expect(extractThemeColorsFromPixels(pixels, 5)).toEqual(colors);
    });

    it('returns the cover\'s second colour as a separate pick instead of shades of the first', () => {
        const colors = extractThemeColorsFromPixels(image(
            [[24, 120, 128], 1300],
            [[30, 132, 140], 200],
            [[226, 120, 52], 1000],
        ), 5);

        const hues = colors.slice(0, 2).map(oklchHue);
        expect(getHueDistance(hues[0], hues[1])).toBeGreaterThan(90);
    });

    it('纯灰封面保留不同亮度的灰色', () => {
        const colors = extractThemeColorsFromPixels(image(
            [[40, 40, 42], 1800],
            [[180, 180, 178], 700],
        ), 5);

        expect(colors).toHaveLength(2);
        expect(colors.every(color => hexToOklch(color)!.C < 0.02)).toBe(true);
    });

    it('过滤透明像素，空图或不需取色时返回空色板', () => {
        expect(extractThemeColorsFromPixels(image([[255, 0, 0, 10], 50], [[20, 40, 60], 10]), 3)).toHaveLength(1);
        expect(extractThemeColorsFromPixels(new Uint8ClampedArray(), 3)).toEqual([]);
        expect(extractThemeColorsFromPixels(image([[20, 40, 60], 10]), 0)).toEqual([]);
    });
});

it('旧内核缺少 imageSmoothingQuality 时仍能读图，画布污染时安全回退', async () => {
    const pixels = image([[40, 80, 120], 1]);
    const getImageData = vi.fn(() => ({ data: pixels }));
    const context = Object.seal({ imageSmoothingEnabled: false, drawImage: vi.fn(), getImageData });
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) });
    vi.stubGlobal('Image', class {
        onload?: () => void;
        set src(_url: string) { this.onload?.(); }
    });
    try {
        const cover = 'blob:https://localhost/cover';
        expect(await loadImagePixels(cover)).toBe(pixels);
        expect(context.drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 50, 50);
        getImageData.mockImplementationOnce(() => { throw new DOMException('CORS', 'SecurityError'); });
        expect(await loadImagePixels(cover, { silent: true })).toBeNull();
    } finally {
        vi.unstubAllGlobals();
    }
});
