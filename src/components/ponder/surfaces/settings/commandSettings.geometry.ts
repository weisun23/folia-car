import type { PonderRelativeRect } from '../../../../types/ponder';

// src/components/ponder/surfaces/settings/commandSettings.geometry.ts
// commandSettings.surface.tsx 画的那几张合成界面的尺寸。坐标系一律是「所属容器的 0..1」。
// 界面用 relativeRectStyle 把一条记录翻成定位，教程的 relative 锚点原样引用同一条记录：
// 两边各写一遍百分比必然走散，高亮框就会落在画出来的元素旁边。

/**
 * 设置 · 通用里「固定命令」那一组，坐标系是那块面板。
 *
 * 三个槽位并排，各是一个下拉。结果层画的是命令窗口本身 —— 这一组配的东西不长在
 * 设置里，而是长在窗口下面那一排，不画出来就只是三个不知道通向哪儿的下拉框。
 */
export const PINNED_COMMANDS_GEOMETRY = {
    heading: { left: 0.04, top: 0.02, width: 0.32, height: 0.08 },
    card: { left: 0.03, right: 0.03, top: 0.14, bottom: 0.02 },
    copy: { left: 0.06, right: 0.06, top: 0.19, height: 0.18 },
    slotFirst: { left: 0.06, top: 0.46, width: 0.28, height: 0.22 },
    slotSecond: { left: 0.36, top: 0.46, width: 0.28, height: 0.22 },
    slotThird: { right: 0.06, top: 0.46, width: 0.28, height: 0.22 },
    /** 以下属于结果层：命令窗口，以及贴在它下面那一排三颗。 */
    palette: { left: 0.08, right: 0.08, top: 0.05, height: 0.60 },
    /** 相对 palette：会随使用次序自己重排的那份列表。 */
    paletteList: { left: 0.05, right: 0.05, top: 0.28, bottom: 0.06 },
    pinnedRow: { left: 0.08, right: 0.08, top: 0.70, height: 0.11 },
} satisfies Record<string, PonderRelativeRect>;
