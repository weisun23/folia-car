import { BLOCK_COLS, BLOCK_ROWS, SLOTS_PER_BLOCK, getBlockTemplate } from './androidMosaicTemplates';

// 以稳定方形螺旋放置官方拼贴块；索引与坐标可互查，拖动只查询视口附近的块。
export interface MosaicRect { x: number; y: number; width: number; height: number }
const GAP = 8;
// 拖动时只延迟卸载已挂载的邻卡，约一张常规封面的回程距离，不扩大新卡的加载范围。
const RETURN_MARGIN = 160;

const getBlockCoordinates = (index: number): [number, number] => {
    if (index === 0) return [0, 0];
    const ring = Math.ceil((Math.sqrt(index + 1) - 1) / 2);
    const side = ring * 2;
    const distance = (side + 1) ** 2 - 1 - index;
    if (distance < side) return [ring - distance, -ring];
    if (distance < side * 2) return [-ring, -ring + distance - side];
    if (distance < side * 3) return [-ring + distance - side * 2, ring];
    return [ring, ring - distance + side * 3];
};

const getBlockIndex = (x: number, y: number): number => {
    const ring = Math.max(Math.abs(x), Math.abs(y));
    const last = (ring * 2 + 1) ** 2 - 1;
    if (y === -ring) return last - ring + x;
    if (x === -ring) return last - ring * 3 - y;
    if (y === ring) return last - ring * 5 - x;
    return last - ring * 7 + y;
};

/** 不依赖总条目数，确保追加页面时所有已有卡片保持原坐标。 */
export const getMosaicCard = (index: number, unit: number): MosaicRect => {
    const [column, row] = getBlockCoordinates(Math.floor(index / SLOTS_PER_BLOCK));
    const slot = getBlockTemplate(column, row)[index % SLOTS_PER_BLOCK];
    return { x: (column * BLOCK_COLS + slot.x) * unit + GAP / 2, y: (row * BLOCK_ROWS + slot.y) * unit + GAP / 2, width: slot.cols * unit - GAP, height: slot.rows * unit - GAP };
};

/** 新卡只查视口与96px缓冲相交的块，拖动折返可复用上次挂载的邻卡。 */
export const getMosaicVisibleIndexes = (count: number, unit: number, viewport: MosaicRect, mounted?: readonly number[]): number[] => {
    const result: number[] = [];
    const left = viewport.x - 96, top = viewport.y - 96;
    const right = viewport.x + viewport.width + 96, bottom = viewport.y + viewport.height + 96;
    for (let row = Math.floor(top / (BLOCK_ROWS * unit)); row <= Math.floor(bottom / (BLOCK_ROWS * unit)); row++) {
        for (let column = Math.floor(left / (BLOCK_COLS * unit)); column <= Math.floor(right / (BLOCK_COLS * unit)); column++) {
            const first = getBlockIndex(column, row) * SLOTS_PER_BLOCK;
            for (let index = first; index < Math.min(count, first + SLOTS_PER_BLOCK); index++) {
                const card = getMosaicCard(index, unit);
                if (card.x < right && card.x + card.width > left && card.y < bottom && card.y + card.height > top) result.push(index);
            }
        }
    }
    if (mounted?.length) {
        const visible = new Set(result);
        for (const index of mounted) {
            if (index >= count || visible.has(index)) continue;
            const card = getMosaicCard(index, unit);
            if (card.x < right + RETURN_MARGIN && card.x + card.width > left - RETURN_MARGIN
                && card.y < bottom + RETURN_MARGIN && card.y + card.height > top - RETURN_MARGIN) result.push(index);
        }
    }
    return result.sort((a, b) => a - b);
};
