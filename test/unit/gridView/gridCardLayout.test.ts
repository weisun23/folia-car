import { describe, expect, it } from 'vitest';
import { compactAndroidGridCardBox, squareGridCardBox } from '../../../src/library/suites/grid/shared/gridCardLayout';
import { HEX_CARD_CENTER_SCALE } from '../../../src/utils/hexCardFalloff';
import { buildHexGridCoords } from '../../../src/library/suites/grid/shared/hexViewport';
import { computeHexCardFrame } from '../../../src/library/suites/grid/shared/hexCardTransform';

// test/unit/gridView/gridCardLayout.test.ts
// The square-card option changes the wall's whole rhythm, not just one card's height. The first
// attempt squared the card by dropping its height alone and shipped a visibly sparse wall of
// undersized cards, so the constant-area property is pinned here rather than left to the eye.

// The four shipped breakpoints, smallest to largest.
const BREAKPOINTS = [
    { cardWidth: 180, cardHeight: 280, spacingX: 205, spacingY: 270 },
    { cardWidth: 220, cardHeight: 330, spacingX: 250, spacingY: 320 },
    { cardWidth: 250, cardHeight: 375, spacingX: 285, spacingY: 365 },
    { cardWidth: 280, cardHeight: 420, spacingX: 320, spacingY: 410 },
];

const area = (box: { cardWidth: number; cardHeight: number }) => box.cardWidth * box.cardHeight;
const cellArea = (box: { spacingX: number; spacingY: number }) => box.spacingX * box.spacingY;

describe('compactAndroidGridCardBox', () => {
    it('保留封面宽度，给文字和48px按钮留位，并保留其他衰减参数', () => {
        expect(compactAndroidGridCardBox({ ...BREAKPOINTS[1], maxDistance: 500 })).toEqual({ cardWidth: 220, cardHeight: 320, spacingX: 218, spacingY: 297, maxDistance: 500 });
        expect(compactAndroidGridCardBox({ cardWidth: 220, cardHeight: 290, spacingX: 250, spacingY: 280 })).toEqual({ cardWidth: 220, cardHeight: 320, spacingX: 249, spacingY: 358 });
    });

    it.each(BREAKPOINTS)('最坏1.1缩放时，$cardWidth宽蜂窝卡片之间仍至少留6px间隙', (original) => {
        // 包含目录墙较矮的卡框，以及平方封面。邻行仅错开半列，不能沿用旧的竖向交叠。
        for (const source of [original, { ...original, cardHeight: original.cardHeight - 30 }, squareGridCardBox(original)]) {
            const box = compactAndroidGridCardBox(source);
            const coords = buildHexGridCoords(37, box.spacingX, box.spacingY);
            for (let index = 0; index < coords.length; index++) {
                for (const neighbor of coords.slice(index + 1)) {
                    const gapX = Math.abs(coords[index].baseX - neighbor.baseX) - box.cardWidth * HEX_CARD_CENTER_SCALE;
                    const gapY = Math.abs(coords[index].baseY - neighbor.baseY) - box.cardHeight * HEX_CARD_CENTER_SCALE;
                    expect(Math.max(gapX, gapY)).toBeGreaterThanOrEqual(6 - 0.00001);
                }
            }
        }
    });

    it('Android平方卡保留平方尺寸，只修正能容纳放大卡片的步距', () => {
        const square = squareGridCardBox(BREAKPOINTS[1]);
        expect(compactAndroidGridCardBox(square).cardHeight).toBe(square.cardWidth);
    });

    it.each(BREAKPOINTS.flatMap((box, index) => [false, true].flatMap(square => [0.2, 0.45, 1, 1.1].map(minScale => ({ box, maxDistance: [420, 500, 580, 660][index], square, minScale })))))('实际缩放矩形留缝并收紧：$box.cardWidth宽、平方=$square、最小缩放=$minScale', ({ box: original, maxDistance, square, minScale }) => {
        const source = { ...(square ? squareGridCardBox(original) : original), maxDistance };
        const box = compactAndroidGridCardBox(source, minScale);
        const coords = buildHexGridCoords(19, box.spacingX, box.spacingY);
        let smallestGap = Infinity;
        // 扫过中心、半卡、网格边界和远离中心的拖动位置，使用实际序列化后的四位缩放。
        for (let row = -3; row <= 3; row++) {
            for (let column = -3; column <= 3; column++) {
                const dx = column * box.spacingX / 2;
                const dy = row * box.spacingY / 2;
                const rectangles = coords.map(coord => {
                    const frame = computeHexCardFrame(coord, dx, dy, { clipRadius: 100000, maxDistance, lodStart: 0, lodEnd: 0, minScale });
                    const scale = Number(frame.transform.match(/scale\(([^)]+)\)/)![1]);
                    return { x: coord.baseX + dx, y: coord.baseY + dy, halfWidth: box.cardWidth * scale / 2, halfHeight: box.cardHeight * scale / 2 };
                });
                for (let index = 0; index < rectangles.length; index++) {
                    for (const neighbor of rectangles.slice(index + 1)) {
                        const current = rectangles[index];
                        const gapX = Math.abs(current.x - neighbor.x) - current.halfWidth - neighbor.halfWidth;
                        const gapY = Math.abs(current.y - neighbor.y) - current.halfHeight - neighbor.halfHeight;
                        smallestGap = Math.min(smallestGap, Math.max(gapX, gapY));
                    }
                }
            }
        }
        expect(smallestGap).toBeGreaterThanOrEqual(6);
        if (minScale < HEX_CARD_CENTER_SCALE) {
            expect(box.spacingX).toBeLessThan(Math.ceil(box.cardWidth * HEX_CARD_CENTER_SCALE + 6));
            expect(box.spacingY).toBeLessThan(Math.ceil(box.cardHeight * HEX_CARD_CENTER_SCALE + 6));
        }
    });
});

describe('squareGridCardBox', () => {
    it('squares the desktop breakpoint without shrinking the card', () => {
        expect(squareGridCardBox(BREAKPOINTS[1])).toEqual({
            cardWidth: 269,
            cardHeight: 269,
            spacingX: 306,
            spacingY: 261,
        });
    });

    it.each(BREAKPOINTS)('keeps card and cell area within 1% at $cardWidth x $cardHeight', (box) => {
        const squared = squareGridCardBox(box);

        expect(squared.cardWidth).toBe(squared.cardHeight);
        expect(Math.abs(area(squared) / area(box) - 1)).toBeLessThan(0.01);
        expect(Math.abs(cellArea(squared) / cellArea(box) - 1)).toBeLessThan(0.01);
    });

    it.each(BREAKPOINTS)('keeps the row overlap and column gap in proportion at $cardWidth x $cardHeight', (box) => {
        const squared = squareGridCardBox(box);

        // Columns are gapped and rows overlap slightly; squaring must not flip either sign.
        expect(squared.spacingX - squared.cardWidth).toBeGreaterThan(0);
        expect(squared.spacingY - squared.cardHeight).toBeLessThan(0);
    });

    it('keeps every other breakpoint field untouched', () => {
        const box = { ...BREAKPOINTS[3], maxDistance: 660, lodStart: 450, lodEnd: 510 };

        expect(squareGridCardBox(box)).toMatchObject({ maxDistance: 660, lodStart: 450, lodEnd: 510 });
    });

    it('leaves an already square box alone', () => {
        const box = { cardWidth: 200, cardHeight: 200, spacingX: 240, spacingY: 190 };

        expect(squareGridCardBox(box)).toEqual(box);
    });
});
