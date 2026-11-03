import { describe, expect, it } from 'vitest';
import { getMosaicCard, getMosaicVisibleIndexes } from '../../../src/library/suites/grid/shared/androidMosaicLayout';
import { getBlockTemplate } from '../../../src/library/suites/grid/shared/androidMosaicTemplates';

// 拼贴坐标只由原始索引决定；分页不会改变旧卡，视口反查不扫描歌曲数组。
describe('Android 稳定多尺寸拼贴', () => {
    it('官方模板与镜像均恰好覆盖12×8且保持12个槽', () => {
        for (let row = -8; row <= 8; row++) for (let column = -8; column <= 8; column++) {
            const cells = new Set<string>();
            const slots = getBlockTemplate(column, row);
            expect(slots).toHaveLength(12);
            let area = 0;
            for (const slot of slots) {
                area += slot.cols * slot.rows;
                for (let x = slot.x; x < slot.x + slot.cols; x++) for (let y = slot.y; y < slot.y + slot.rows; y++) cells.add(`${x}/${y}`);
            }
            expect(area).toBe(96); expect(cells.size).toBe(96);
        }
    });
    it('3000张保持最小触控面积、实际间距与零交叠', () => {
        const cards = Array.from({ length: 3000 }, (_, index) => getMosaicCard(index, 48));
        expect(new Set(cards.slice(0, 12).map(card => `${card.width}/${card.height}`)).size).toBeGreaterThan(3);
        for (let i = 0; i < cards.length; i++) {
            const a = cards[i];
            expect(Math.min(a.width, a.height)).toBeGreaterThanOrEqual(48);
            for (let j = i + 1; j < cards.length; j++) {
                const b = cards[j];
                if (!(a.x + a.width <= b.x - 8 || b.x + b.width <= a.x - 8 || a.y + a.height <= b.y - 8 || b.y + b.height <= a.y - 8)) throw new Error(`卡片${i}与${j}交叠或间距不足`);
            }
        }
    });

    it('补页前缀坐标不变，可见索引确定且保留真实相对顺序', () => {
        const first = Array.from({ length: 25 }, (_, index) => getMosaicCard(index, 48));
        expect(Array.from({ length: 3000 }, (_, index) => getMosaicCard(index, 48)).slice(0, 25)).toEqual(first);
        const visible = getMosaicVisibleIndexes(3000, 48, { x: -300, y: -200, width: 1024, height: 600 });
        expect(visible.length).toBeGreaterThan(0);
        expect(visible.length).toBeLessThan(100);
        expect(visible).toEqual([...visible].sort((a, b) => a - b));
        expect(getMosaicVisibleIndexes(3000, 48, { x: -300, y: -200, width: 1024, height: 600 })).toEqual(visible);
    });

    it('所有远端卡都能从自身视口反查定位', () => {
        for (const index of [0, 11, 12, 107, 1260, 2999]) {
            const card = getMosaicCard(index, 48);
            expect(getMosaicVisibleIndexes(3000, 48, { ...card })).toContain(index);
        }
    });
});
