import { useCallback, useMemo, useRef, type MutableRefObject, type RefObject } from 'react';
import { getViewWorldBounds } from '../../../components/wall/wallView';
import { overlaps } from '../../../components/wall/layout';
import type { WallSlot } from '../../../components/wall/wallSlots';
import { BRAVAIS_BLOCK_SHAPE, shapeSlotFromKey, type BravaisWallShape } from './bravaisWallShape';
import { findNearestSlot, resolveSlotFace, resolveSlotItem, type BravaisDisplay } from './bravaisDisplay';
import { findDisplayItemSlot } from './bravaisItemSlots';
import type { BravaisHomeShortcut } from './bravaisHomeModels';
import { setBravaisPendingOrigin } from './bravaisStageStore';
import { armBravaisPlayingCard } from './bravaisPlayingCard';
import { setBravaisWallHoverKey, useBravaisUiStore } from './bravaisUiStore';
import { resolveSeamEntry } from './bravaisSeamFocus';
import { BRAVAIS_SEAM_FLIP_ATTRIBUTE } from './bravaisSeamMotion';
import type { BravaisTileHandlers } from './BravaisTile';
import type { BravaisFrameState } from './useBravaisFrame';
import type { useBravaisFocus } from './useBravaisFocus';
import { seamPointOf } from './bravaisAnchor';

// src/library/suites/bravais/useBravaisInteractions.ts
// 连接墙面磁贴、播放按钮、收藏集合入口与筛选提交后的焦点定位。

type BravaisFocus = ReturnType<typeof useBravaisFocus>;

/** fb3：宿主经 stage 契约交来的播放开关与「进入播放视图」（最新值放 ref 里，磁贴的 handlers 才能保持同一个对象）。 */
export type BravaisStagePlayback = {
    toggle?: () => void;
    enter?: () => void;
};

/** slot key → slot，按墙此刻的形状（bravaisWallShape）。 */
export const bravaisSlotFromKey = (key: string | null, shape: BravaisWallShape = BRAVAIS_BLOCK_SHAPE): WallSlot | null => (
    shapeSlotFromKey(shape, key)
);

const NO_MENU: readonly never[] = [];

export const useBravaisInteractions = ({
    displayRef,
    focus,
    slotsRef,
    frameRef,
    fieldRef,
    seamRef,
    seamTabRef,
    playbackRef,
    togglesCurrent,
    hasEnter,
}: {
    displayRef: MutableRefObject<BravaisDisplay | null>;
    focus: BravaisFocus;
    slotsRef: MutableRefObject<readonly WallSlot[]>;
    frameRef: MutableRefObject<BravaisFrameState>;
    fieldRef: RefObject<HTMLDivElement | null>;
    seamRef: RefObject<HTMLDivElement | null>;
    /** 缝的边缘标签（折叠 / 出屏收起时点它恢复）：不在 seamRef 里，但算缝的一部分。 */
    seamTabRef: RefObject<HTMLButtonElement | null>;
    playbackRef: MutableRefObject<BravaisStagePlayback>;
    /** 宿主给了播放开关（正在播放的那首上，play 改为暂停 / 继续）。 */
    togglesCurrent: boolean;
    /** 宿主给了「进入播放视图」。 */
    hasEnter: boolean;
}) => {
    // 只取 focus 里身份稳定的成员：磁贴的 handlers 要跨渲染保持同一个对象，否则每张磁贴的 memo 都会失效。
    const { focusSlot, expand, collapse, expandedRef } = focus;
    const itemAt = useCallback((slotKey: string | null) => {
        const slot = bravaisSlotFromKey(slotKey, displayRef.current?.shape);
        return slot ? resolveSlotItem(displayRef.current, slot) : null;
    }, [displayRef]);

    /** 从一张磁贴打开下一层：先记下起点（新层到达时它原地成为第 1 项）。 */
    const openFrom = useCallback((slotKey: string, open: () => void) => {
        const layer = displayRef.current?.layer;
        if (!layer) return;
        setBravaisPendingOrigin({ fromLayerKey: layer.key, slotKey });
        open();
    }, [displayRef]);

    const handlers = useMemo<BravaisTileHandlers>(() => ({
        activate: slotKey => {
            const slot = bravaisSlotFromKey(slotKey, displayRef.current?.shape);
            const item = itemAt(slotKey);
            const layer = displayRef.current?.layer;
            if (!slot || !item || !layer) {
                // 窗不是墙面：点它没有反应（聚焦卡仍展开）。
                if (slot && resolveSlotFace(displayRef.current, slot).kind === 'window') return;
                collapse();
                return;
            }
            focusSlot(slot);
            // B9 批量模式：点卡片只切换选中，绝不进入文件夹（GridMap onSelect 里批量模式的提前 return）。
            const batch = layer.home?.batch;
            if (batch) {
                batch.toggle(item.key);
                return;
            }
            if (item.kind === 'track') {
                if (expandedRef.current !== slotKey) expand(slot);
                return;
            }
            collapse();
            if (!layer.onOpenItem) return;
            // 私人 FM：直接播放、不进新层，不记起点（否则下一次换页签会把它当起点）。
            if (item.direct) layer.onOpenItem(item.key);
            else openFrom(slotKey, () => layer.onOpenItem!(item.key));
        },
        toggleHidden: slotKey => {
            const item = itemAt(slotKey);
            if (item?.hideable) displayRef.current?.layer.home?.onToggleHidden?.(item.key);
        },
        play: slotKey => {
            const item = itemAt(slotKey);
            const layer = displayRef.current?.layer;
            if (!item || !layer) return;
            const toggle = playbackRef.current.toggle;
            if (toggle && layer.nowPlayingKey === item.key) {
                toggle();
                return;
            }
            armBravaisPlayingCard(layer.key, item.key);
            layer.onPlayItem?.(item.key);
        },
        togglesCurrent,
        enterPlayback: hasEnter ? () => playbackRef.current.enter?.() : undefined,
        enqueue: slotKey => {
            const item = itemAt(slotKey);
            if (item) displayRef.current?.layer.onEnqueueItem?.(item.key);
        },
        canOpenAlbum: itemKey => Boolean(displayRef.current?.layer.canOpenAlbum?.(itemKey)),
        openAlbum: slotKey => {
            const item = itemAt(slotKey);
            const layer = displayRef.current?.layer;
            if (item && layer?.onOpenAlbum && layer.canOpenAlbum?.(item.key)) openFrom(slotKey, () => layer.onOpenAlbum!(item.key));
        },
        canOpenArtist: (itemKey, index) => Boolean(displayRef.current?.layer.canOpenArtist?.(itemKey, index)),
        openArtist: (slotKey, index) => {
            const item = itemAt(slotKey);
            const layer = displayRef.current?.layer;
            if (item && layer?.onOpenArtist && layer.canOpenArtist?.(item.key, index)) {
                openFrom(slotKey, () => layer.onOpenArtist!(item.key, index));
            }
        },
        // B7：聚焦卡「⋯」。移出歌单先记下这张的 slot（两段翻牌从它开始）、收起聚焦卡，再交给 surface。
        menuFor: itemKey => displayRef.current?.layer.entries?.menuFor?.(itemKey) ?? NO_MENU,
        runMenu: (slotKey, actionId) => {
            const item = itemAt(slotKey);
            const layer = displayRef.current?.layer;
            if (!item || !layer?.entries?.onMenuAction) return;
            if (actionId === 'remove-entry') {
                useBravaisUiStore.setState({ removalOrigin: { layerKey: layer.key, slotKey } });
                collapse();
            }
            layer.entries.onMenuAction(item.key, actionId);
        },
        // 悬停磁贴：列表面板开着时高亮并滚到对应的行（列表 ↔ 墙联动）。
        hover: slotKey => {
            const layer = displayRef.current?.layer;
            if (!layer || useBravaisUiStore.getState().panelFor !== layer.key) return;
            setBravaisWallHoverKey(slotKey ? itemAt(slotKey)?.key ?? null : null);
        },
    }), [collapse, displayRef, expand, expandedRef, focusSlot, hasEnter, itemAt, openFrom, playbackRef, togglesCurrent]);

    const hasContent = useCallback((slot: WallSlot) => resolveSlotItem(displayRef.current, slot) !== null, [displayRef]);

    /** 第一次按方向键：落在屏内离缝最近的有内容磁贴。 */
    const seedSlot = useCallback(() => {
        const { view, center } = frameRef.current;
        if (!view) return null;
        const visible = getViewWorldBounds(center, view);
        const onScreen = slotsRef.current.filter(slot => overlaps(
            { left: slot.x, right: slot.x + slot.width, top: slot.y, bottom: slot.y + slot.height },
            visible,
        ));
        return findNearestSlot(onScreen, seamPointOf(frameRef.current), hasContent);
    }, [frameRef, hasContent, slotsRef]);

    const focusWall = useCallback(() => fieldRef.current?.focus({ preventScroll: true }), [fieldRef]);

    /** 上次离开缝时焦点停在的控件（Tab 回缝时还给它）。 */
    const lastSeamFocusRef = useRef<Element | null>(null);
    /**
     * 键盘在缝的边缘标签上按 Enter 恢复缝之后：等缝张开（开口补间放完、内容不透明、没有在翻）再把焦点交进缝里，落点与
     * Tab 进缝相同。等待中焦点被放到了别处（不是 body、也不是那颗标签）就作罢；最多等 2 秒。
     */
    const focusSeamWhenOpen = useCallback(() => {
        const startedAt = performance.now();
        const step = () => {
            const active = document.activeElement;
            if (active && active !== document.body && active !== seamTabRef.current) return;
            const seam = seamRef.current;
            if (!seam?.isConnected || performance.now() - startedAt > 2000) return;
            const content = seam.querySelector<HTMLElement>('.bravais-seam-content');
            const open = content !== null && Number(content.style.opacity || '1') >= 1
                && !seam.querySelector(`[${BRAVAIS_SEAM_FLIP_ATTRIBUTE}]`);
            const entry = open ? resolveSeamEntry(seam, lastSeamFocusRef.current) : null;
            if (entry) entry.focus({ preventScroll: true });
            else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
    }, [seamRef, seamTabRef]);

    /** 文本筛选提交后，把结果焦点移到当前页第一项。 */
    const focusFirst = useCallback((): boolean => {
        const display = displayRef.current;
        if (!display) return false;
        const start = display.finite
            ? (display.layer.items.length > 0 ? display.finite.order[0] ?? null : null)
            : bravaisSlotFromKey(display.startSlotKey, display.shape) ?? seedSlot();
        if (!start) return false;
        focusWall();
        focusSlot(start, { reveal: true });
        return true;
    }, [displayRef, focusSlot, focusWall, seedSlot]);

    /**
     * 缝里的直达入口（特殊集合）：与点墙上那张卡同一条打开路径。先在墙上找这一项此刻屏内离缝最近的一份，找得到就把它记成
     * 起点磁贴、走层描述的 onOpenItem（与点它一样）；找不到（别的 section、被过滤掉、在屏外）就不经墙打开，并明确记下
     * 「这次没有起点」：新层不沿用它自己布局记忆里的起点（上次 Esc 离开时留下的），也不拿键盘焦点那张补，以缝为中心排序。
     * 私人 FM 直接播放，不记起点。聚焦卡先收起（与点非歌曲磁贴一样）。
     */
    const openShortcut = useCallback((shortcut: BravaisHomeShortcut) => {
        const display = displayRef.current;
        const layer = display?.layer;
        if (!layer) {
            shortcut.open();
            return;
        }
        collapse();
        if (shortcut.direct) {
            shortcut.open();
            return;
        }
        const { view, center } = frameRef.current;
        const slot = findDisplayItemSlot(display, shortcut.itemKey, seamPointOf(frameRef.current));
        const visible = view ? getViewWorldBounds(center, view) : null;
        const onScreen = slot && visible
            && slot.centerX >= visible.left && slot.centerX <= visible.right
            && slot.centerY >= visible.top && slot.centerY <= visible.bottom;
        if (slot && onScreen && layer.onOpenItem && resolveSlotItem(display, slot)?.key === shortcut.itemKey) {
            openFrom(slot.key, () => layer.onOpenItem!(shortcut.itemKey));
            return;
        }
        setBravaisPendingOrigin({ fromLayerKey: layer.key, slotKey: null });
        shortcut.open();
    }, [collapse, displayRef, frameRef, openFrom]);

    return { handlers, focusFirst, itemAt, seedSlot, focusWall, focusSeamWhenOpen, openShortcut };
};
