import { HEX_CARD_CENTER_SCALE, HEX_CARD_MIN_SCALE_DEFAULT } from '../../../../utils/hexCardFalloff';

// src/library/suites/grid/shared/gridCardLayout.ts
// Card-box adjustments the folia hex walls share. Kept out of GridView and ArtistGridView because
// both hold their own breakpoint table and would otherwise each carry a copy of this arithmetic.

export type GridCardBox = {
    cardWidth: number;
    cardHeight: number;
    spacingX: number;
    spacingY: number;
    maxDistance?: number;
};

/** Android 固定卡框预留文字与 48px 操作行，并按实际距离衰减求不相交的最小步距。 */
export const compactAndroidGridCardBox = <T extends GridCardBox>(box: T, minScale = HEX_CARD_MIN_SCALE_DEFAULT): T => {
    // 平方选项保留正方形，普通卡则保留方封面以及紧凑但完整的文字、按钮区域。
    const cardHeight = box.cardWidth === box.cardHeight ? box.cardHeight : Math.max(box.cardWidth + 100, box.cardHeight - 20);
    const spacing = (size: number): number => {
        if (box.maxDistance === undefined) return Math.ceil(size * HEX_CARD_CENTER_SCALE + 6);
        const radius = Math.max(box.maxDistance, 1);
        // 两卡到视口中心的距离和至少等于卡距，因此不会同时处于最大缩放。
        // 同排用横轴、错排用纵轴分别保证留缝；6.1px涵盖实际缩放四位小数的取整误差。
        const nearSpacing = (size * HEX_CARD_CENTER_SCALE + 6.1) / (1 + size * (HEX_CARD_CENTER_SCALE - minScale) / (2 * radius));
        const farSpacing = size * (HEX_CARD_CENTER_SCALE + minScale) / 2 + 6.1;
        return Math.ceil(Math.max(nearSpacing, farSpacing));
    };
    return { ...box, cardHeight, spacingX: spacing(box.cardWidth), spacingY: spacing(cardHeight) };
};

/**
 * Squares the card box for the square-card option, at constant area.
 *
 * The side is the geometric mean of the poster box, so the square card covers the same artwork
 * area the breakpoint was tuned to show — squaring by simply dropping the height instead loses a
 * third of the card and leaves the wall looking sparse. Each axis' spacing then scales by that
 * axis' own change, which keeps every gap in proportion and keeps the grid cell's area identical.
 *
 * The two scale factors multiply to exactly 1, so the wall's radial density is unchanged and
 * `maxDistance` / `lodStart` / `lodEnd` need no adjustment: a card N rings out sits where it did.
 */
export const squareGridCardBox = <T extends GridCardBox>(box: T): T => {
    const side = Math.round(Math.sqrt(box.cardWidth * box.cardHeight));
    return {
        ...box,
        cardWidth: side,
        cardHeight: side,
        spacingX: Math.round(box.spacingX * (side / box.cardWidth)),
        spacingY: Math.round(box.spacingY * (side / box.cardHeight)),
    };
};
