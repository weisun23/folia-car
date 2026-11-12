import React, { useCallback, useEffect, useMemo, useRef, useState, useDeferredValue } from 'react';
import { motion, useMotionValue, animate, AnimatePresence, useDragControls, frame, cancelFrame } from 'framer-motion';
import { Check, ChevronLeft, Disc, Eye, EyeOff, List, ListFilter, X } from 'lucide-react';
import GridPanelToggleIndicator from '../shared/GridPanelToggleIndicator';
import { useTranslation } from 'react-i18next';
import { Theme } from '../../../../types';
import { useFoliaHexViewport } from '../shared/useFoliaHexViewport';
import { SidePanelList, CollectionListItem } from '../../../../components/shared/SidePanelList';
import { GridListSearchButton } from '../../../../components/shared/GridListSearchButton';
import { useGridCommandFilter } from '../../../../hooks/useGridCommandFilter';
import GridMapBatchPanel from './GridMapBatchPanel';
import type { LibraryDirectoryBatchConfig, LibraryDirectoryBatchContext, LibraryDirectoryItem } from '../../../core/directory/directory.contract';
import { DEFAULT_DIRECTORY_SESSION_ID } from '../../../core/directory/directorySession';
import { getLibraryDirectorySession } from '../../../core/directory/useLibraryDirectorySessionStore';
import { useLibraryDirectoryQuery } from '../../../core/directory/useLibraryDirectoryQuery';
import { useLibraryDirectorySelection } from '../../../core/directory/useLibraryDirectorySelection';
import { useLibraryDirectoryVisibility } from '../../../core/directory/useLibraryDirectoryVisibility';
import { useLibraryDirectoryScope } from '../../../core/directory/useLibraryDirectoryScope';
import { useLibraryDirectoryActions } from '../../../core/directory/useLibraryDirectoryActions';
import { useLibraryDirectorySurfaceRegistration } from '../../../core/directory/useLibraryDirectorySurfaceRegistration';
import { filterDeclaredDirectorySurfaceActions, resolveDirectorySurfaceActions } from '../../../core/directory/directorySurface';
import type { LibraryDeclaredActions } from '../../../core/suite/suite.contract';
import {
    resolveGridMapDisplayIndex,
    resolveGridMapEscapeAction,
    resolveGridMapSourceIndex,
    shouldSuppressGridMapSelection,
} from './gridMapNavigation';
import { resolveGridMapCardTitle, resolveGridMapFolderLabel } from './gridMapCardText';
import { getSizedCoverUrl } from '../../../../utils/coverUrl';
import { isHideableDirectoryItem } from '../../../core/directory/directoryVisibility';
import { useSidePanelBottomPx } from '../../../../hooks/usePlayerBottomBarBottomPx';
import { hasBlockingWindow, isTextEntryTarget } from '../../../../utils/keyboardTargets';
import { isAndroidCar } from '../../../../android/nativeBridge';
import { markAndroidLibraryMotion, releaseAndroidLibraryMotion, useAndroidCachedCover } from '../../../../hooks/useAndroidCachedCover';
import { compactAndroidGridCardBox } from '../shared/gridCardLayout';
import { AndroidMosaicWall } from '../shared/AndroidMosaicWall';
import { useHomeLayoutSettingsStore } from '../../../../stores/useHomeLayoutSettingsStore';
import { applyHexCardFrameStyles, computeHexCardFrame, createHexCardFrameStyleCache, type HexCardFrameStyleCache } from '../shared/hexCardTransform';

// src/library/suites/grid/directory/GridMap.tsx
// Hexagonal honeycomb layout showing all collections (playlists, albums, radios).
// Click on any collection card to select it and jump/center to it in Grid3D view.

/**
 * GridMap 的一张卡：目录条目的契约（core/directory/directory.contract）加上网格自己随卡带回的原对象。
 * rawCollection 只在网格内部流转（点卡时原样交回 onSelectCollection），core 不认识它。
 */
export interface GridMapItem extends LibraryDirectoryItem {
    rawCollection?: unknown;
}

/** 旧名：批量配置与批量范围的契约在 core/directory/directory.contract。 */
export type GridMapBatchConfig = LibraryDirectoryBatchConfig;
export type GridMapBatchContext = LibraryDirectoryBatchContext<GridMapItem>;

interface GridMapProps {
    /** 车机默认墙嵌入首页内容区，保留目录列表与展开管理。 */
    embedded?: boolean;
    /** 目录会话 key（core/directory/directorySession 的 directoryKey）：筛选词、批选、隐藏视图都存在会话里。 */
    directoryKey?: string;
    /**
     * 网格 suite 在 entry 里声明的首页动作。目录 surface 发布的命令 = core 判定 ∩ 声明（与 TUI 的目录相同）；
     * 不给时（单独挂 GridMap 的地方）只按 core 判定。
     */
    declaredHomeActions?: LibraryDeclaredActions;
    title: string;
    subtitle?: string;
    items: GridMapItem[];
    initialFocusedIndex?: number;
    onFocusedIndexChange?: (index: number) => void;
    onBack: () => void;
    onSelectCollection: (collection: any, index: number) => void;
    onActivateCollection?: (collection: any, index: number) => void;
    theme: Theme;
    isDaylight: boolean;
    isInteractive?: boolean;
    /** 当前作用域里隐藏的条目 id（来自 core 的隐藏 store，由外层按作用域取好）。 */
    hiddenIds?: ReadonlySet<string>;
    onTogglePlaylistHidden?: (item: GridMapItem) => void;
    batchConfig?: GridMapBatchConfig;
}

const NO_HIDDEN_IDS: ReadonlySet<string> = new Set();

const compactDescription = (description?: string, maxLength = 72) => {
    if (!description) return '';
    const normalized = description.replace(/\s+/g, ' ').trim();
    return normalized.length > maxLength ? `${normalized.substring(0, maxLength)}...` : normalized;
};

/**
 * Renders a simplified polaroid-style card representing a collection.
 * Designed to be clicked to immediately select and center the item.
 */
const MapCard = React.memo<{
    item: GridMapItem;
    index: number;
    isDaylight: boolean;
    onSelect: (index: number) => void;
    isPlaylistEditMode: boolean;
    isHidden: boolean;
    isBatchMode: boolean;
    isBatchSelected: boolean;
    onTogglePlaylistHidden?: (item: GridMapItem) => void;
    cardWidth: number;
    cardHeight: number;
    paused: boolean;
}>(
    ({
        item,
        index,
        isDaylight,
        onSelect,
        isPlaylistEditMode,
        isHidden,
        isBatchMode,
        isBatchSelected,
        onTogglePlaylistHidden,
        cardWidth,
        cardHeight,
        paused,
    }) => {
        const { t } = useTranslation();
        const isPlaylistSelectionDisabled = isPlaylistEditMode && isHideableDirectoryItem(item);
        // 文件夹卡（含虚拟的「全部歌曲」）的标题、描述行数、「本目录 N 首」都按 folderLabel 判断，见 gridMapCardText。
        const folderLabel = resolveGridMapFolderLabel(item);
        const displayName = resolveGridMapCardTitle(item);
        const isCar = isAndroidCar();
        const cachedCover = useAndroidCachedCover(item.coverUrl, isCar, undefined, paused);
        const coverSource = isCar ? cachedCover : getSizedCoverUrl(item.coverUrl, 512);
        // Android 卡框与蜂窝步距一致；文字区域固定预留100px，旧内核空封面也显式占据方形。
        const androidSquareSize = isCar ? Math.max(0, Math.min(cardWidth - 26, cardHeight - 126)) : undefined;
        const androidDetailStyle = isCar ? { maxHeight: 14, lineHeight: '14px', overflow: 'hidden', whiteSpace: 'nowrap' as const, textOverflow: 'ellipsis' } : undefined;

        return (
            <div
                className={`rounded-xl p-3 flex flex-col items-center border backdrop-blur-md transition-all duration-300 shadow-lg theme-polaroid-card ${
                    isPlaylistSelectionDisabled ? 'cursor-default' : 'cursor-pointer hover:shadow-2xl'
                } ${isBatchMode && !isBatchSelected ? 'opacity-35 grayscale' : ''}`}
                style={{
                    width: cardWidth,
                    minHeight: cardHeight,
                    height: isCar ? cardHeight : 'auto',
                    overflow: isCar ? 'hidden' : undefined,
                }}
                onClick={(e) => {
                    e.stopPropagation();
                    if (!isPlaylistSelectionDisabled) onSelect(index);
                }}
            >
                {/* Square Polaroid Photo Area */}
                <div className="w-full aspect-square rounded-lg overflow-hidden bg-zinc-200/60 dark:bg-zinc-800/60 relative shadow-inner flex items-center justify-center shrink-0" style={{ width: androidSquareSize, height: androidSquareSize }}>
                    {coverSource ? (
                        <>
                            <img
                                src={coverSource}
                                alt={displayName}
                                loading="lazy"
                                decoding="async"
                                ref={(el) => {
                                    if (el && el.complete) {
                                        el.style.opacity = '1';
                                        const placeholder = el.nextElementSibling as HTMLElement;
                                        if (placeholder) {
                                            placeholder.style.opacity = '0';
                                            placeholder.style.display = 'none';
                                        }
                                    }
                                }}
                                onLoad={(e) => {
                                    const img = e.currentTarget;
                                    img.style.opacity = '1';
                                    const placeholder = img.nextElementSibling as HTMLElement;
                                    if (placeholder) {
                                        placeholder.style.opacity = '0';
                                        setTimeout(() => {
                                            placeholder.style.display = 'none';
                                        }, 350);
                                    }
                                }}
                                className="w-full h-full object-cover transition-opacity duration-350 pointer-events-none select-none opacity-0"
                            />
                            <div className="absolute inset-0 bg-zinc-300/40 dark:bg-zinc-700/40 transition-opacity duration-350 flex items-center justify-center">
                                <Disc size={48} className="opacity-20 animate-spin" style={{ animationDuration: '3s', color: 'var(--text-primary)' }} />
                            </div>
                        </>
                    ) : (
                        <div className="absolute inset-0 bg-zinc-300/40 dark:bg-zinc-700/40 flex items-center justify-center">
                            <Disc size={48} className="opacity-20" style={{ color: 'var(--text-primary)' }} />
                        </div>
                    )}
                    {isPlaylistEditMode && isHideableDirectoryItem(item) && onTogglePlaylistHidden && (
                        <button
                            type="button"
                            onClick={(event) => {
                                event.stopPropagation();
                                onTogglePlaylistHidden(item);
                            }}
                            className={`absolute right-2 top-2 z-10 flex h-9 w-9 items-center justify-center rounded-full border border-white/20 shadow-lg backdrop-blur-md transition-transform hover:scale-105 active:scale-95 ${
                                isHidden ? 'bg-red-500/80 text-white' : 'bg-black/45 text-white'
                            }`}
                            title={t(isHidden ? 'home.showPlaylist' : 'home.hidePlaylist')}
                        >
                            {isHidden ? <EyeOff size={17} /> : <Eye size={17} />}
                        </button>
                    )}
                    {isBatchMode && (
                        <span className={`absolute left-2 top-2 z-10 flex h-8 w-8 items-center justify-center rounded-full border shadow-lg backdrop-blur-md ${
                            isBatchSelected ? 'border-sky-300/50 bg-sky-500 text-white' : 'border-white/20 bg-black/45 text-white'
                        }`}>
                            {isBatchSelected ? <Check size={16} strokeWidth={3} /> : <X size={15} />}
                        </span>
                    )}
                </div>

                {/* Bottom Polaroid Frame Label Details */}
                <div className={`w-full flex-1 flex flex-col justify-between text-left min-w-0 ${isCar ? 'pt-2 min-h-0' : 'pt-3'}`}>
                    <div className={`space-y-1 ${isCar ? 'min-h-0' : 'mb-2'}`}>
                        <div className="text-xs font-bold tracking-tight opacity-90 max-w-full line-clamp-2 whitespace-normal break-words" style={isCar ? { maxHeight: 28, lineHeight: '14px', overflow: 'hidden' } : undefined}>
                            {displayName}
                        </div>
                        {item.description && (
                            <div
                                className={`text-[10px] opacity-55 max-w-full font-medium whitespace-normal break-words ${folderLabel ? 'line-clamp-2' : 'line-clamp-1'}`}
                                title={folderLabel ? item.description : undefined}
                                style={androidDetailStyle}
                            >
                                {item.description}
                            </div>
                        )}
                        {compactDescription(item.summary) && (
                            <div className="text-[10px] leading-snug opacity-45 max-w-full font-medium line-clamp-2 whitespace-normal break-words" style={androidDetailStyle}>
                                {compactDescription(item.summary)}
                            </div>
                        )}
                        {folderLabel && typeof item.trackCount === 'number' && item.trackCount > 0 && (
                            <div className="text-[10px] leading-snug opacity-45 max-w-full font-medium" style={androidDetailStyle}>
                                {t('home.gridFolderDirectTrackCount', { count: item.trackCount })}
                            </div>
                        )}
                    </div>
                </div>
            </div>
        );
    },
    (prev, next) => {
        return (
            prev.item.id === next.item.id &&
            prev.index === next.index &&
            prev.item.name === next.item.name &&
            prev.item.coverUrl === next.item.coverUrl &&
            prev.item.description === next.item.description &&
            prev.item.summary === next.item.summary &&
            prev.item.trackCount === next.item.trackCount &&
            prev.item.type === next.item.type &&
            prev.isDaylight === next.isDaylight &&
            prev.isPlaylistEditMode === next.isPlaylistEditMode &&
            prev.isHidden === next.isHidden &&
            prev.isBatchMode === next.isBatchMode &&
            prev.isBatchSelected === next.isBatchSelected &&
            prev.onTogglePlaylistHidden === next.onTogglePlaylistHidden &&
            prev.cardWidth === next.cardWidth &&
            prev.cardHeight === next.cardHeight &&
            prev.paused === next.paused &&
            prev.onSelect === next.onSelect
        );
    }
);

export const GridMap: React.FC<GridMapProps> = ({
    embedded = false,
    directoryKey = DEFAULT_DIRECTORY_SESSION_ID,
    declaredHomeActions,
    title,
    subtitle,
    items = [],
    initialFocusedIndex = 0,
    onFocusedIndexChange,
    onBack,
    onSelectCollection,
    onActivateCollection,
    theme,
    isDaylight,
    isInteractive = true,
    hiddenIds = NO_HIDDEN_IDS,
    onTogglePlaylistHidden,
    batchConfig,
}) => {
    const { t } = useTranslation();
    const isCar = isAndroidCar();
    const androidLibraryView = useHomeLayoutSettingsStore(state => state.androidDirectoryView);
    const useAndroidMosaic = isCar && androidLibraryView === 'mosaic';
    const bottomBarPanelBottomPx = useSidePanelBottomPx();
    const containerRef = useRef<HTMLDivElement>(null);
    const dragControls = useDragControls();
    const [focusedIndex, setFocusedIndex] = useState(initialFocusedIndex);
    const [mosaicRevealTimes, setMosaicRevealTimes] = useState(0);
    const mosaicQueryRef = useRef<string | null>(null);
    const initialFocusedItemRef = useRef<GridMapItem | undefined>(items[initialFocusedIndex]);
    const focusedIndexRef = useRef(initialFocusedIndex);
    const lastUpdateRef = useRef(0);
    const pendingTimeoutRef = useRef<NodeJS.Timeout | null>(null);
    const suppressSelectionRef = useRef(false);
    const wheelTargetRef = useRef({ x: 0, y: 0 });

    // 筛选词、批选与隐藏视图在 core 的目录会话里（换 suite 不丢；关地图时由外层清掉）。
    const { query: searchQuery, setQuery: setSearchQuery, port: queryPort } = useLibraryDirectoryQuery(directoryKey);
    // The filter box is the command palette now; this grid only says who owns typing and where the
    // box belongs. See useGridCommandFilter for why all three grids stopped carrying their own.
    const isFiltering = useGridCommandFilter({
        isInteractive,
        port: queryPort,
        // The box was an absolutely positioned child of the canvas; it still is.
        anchorRef: containerRef,
    });
    const deferredSearchQuery = useDeferredValue(searchQuery);

    const [showSidePanel, setShowSidePanel] = useState(false);
    // 侧面板（批量面板或隐藏管理面板）一般从关着开始；但目录会话跨 suite 保留：会话里已经有选择或管理隐藏视图时
    // （例如刚从 TUI 切过来），挂载时面板直接开着把它们显示出来——不是「打开面板」，所以不清选择。
    // 用户自己打开 / 关闭面板时清掉选择与隐藏视图仍是网格的规则（openCutInPanel / closeCutInPanel）。
    const [showCutInPanel, setShowCutInPanel] = useState(() => {
        const session = getLibraryDirectorySession(directoryKey);
        const restorable = session.selectedIds.length > 0 || session.visibilityMode !== 'browse';
        return restorable && (Boolean(batchConfig) || items.some(isHideableDirectoryItem));
    });
    // 批量面板「从曲库删除」的确认框；放在这里而不是面板里，命令面板的删除命令也只是把它打开。
    const [isRemoveConfirmOpen, setRemoveConfirmOpen] = useState(false);
    const {
        selectedIds: selectedBatchItemIds,
        setSelected: setBatchItemsSelected,
        toggleSelected: toggleBatchItemSelected,
        replaceSelection: replaceBatchSelection,
        resetSelection: resetBatchSelection,
    } = useLibraryDirectorySelection(directoryKey);
    // 隐藏编辑模式就是「管理隐藏」视图：显示全部并标出隐藏的（manage），或只看隐藏的（manage-hidden-only）。
    const {
        visibilityMode,
        setVisibilityMode,
        toggleManageHidden: togglePlaylistEditMode,
        toggleHiddenOnly,
    } = useLibraryDirectoryVisibility(directoryKey);
    const isPlaylistEditMode = visibilityMode !== 'browse';
    const showHiddenPlaylistsOnly = visibilityMode === 'manage-hidden-only';
    const hasHideableItems = useMemo(() => items.some(isHideableDirectoryItem), [items]);
    const hasCutInPanel = hasHideableItems || Boolean(batchConfig);

    const selectDisplayedItem = useCallback((item: GridMapItem, displayIndex: number) => {
        const sourceIndex = resolveGridMapSourceIndex(items, item, displayIndex);
        onSelectCollection(item.rawCollection || item, sourceIndex);
    }, [items, onSelectCollection]);
    const activateDisplayedItem = useCallback((item: GridMapItem, displayIndex: number) => {
        const sourceIndex = resolveGridMapSourceIndex(items, item, displayIndex);
        (onActivateCollection || onSelectCollection)(item.rawCollection || item, sourceIndex);
    }, [items, onActivateCollection, onSelectCollection]);

    // 范围 = 可见（隐藏视图）→ 筛选 → 选中；选中的按卡片顺序排（core/directory/directoryBatch）。
    const { displayItems, context: batchContext } = useLibraryDirectoryScope({
        items,
        hiddenIds,
        visibilityMode,
        query: deferredSearchQuery,
        selectedIds: selectedBatchItemIds,
    });
    useEffect(() => {
        const item = displayItems[focusedIndex];
        if (item && isInteractive) onFocusedIndexChange?.(resolveGridMapSourceIndex(items, item, focusedIndex));
    }, [displayItems, focusedIndex, isInteractive, items, onFocusedIndexChange]);

    // 打开与关闭侧面板都从空选择、浏览视图开始（原先的组件状态语义）。
    const openCutInPanel = useCallback(() => {
        resetBatchSelection();
        setRemoveConfirmOpen(false);
        setShowCutInPanel(true);
    }, [resetBatchSelection]);
    const closeCutInPanel = useCallback(() => {
        setShowCutInPanel(false);
        setRemoveConfirmOpen(false);
        resetBatchSelection();
    }, [resetBatchSelection]);

    // 命令面板的目录 surface：只在地图可交互时注册；动作能不能做读 core 的批量能力（与面板按钮同源），
    // 再与网格 suite 声明的首页动作取交集（与 TUI 的目录同一条规则：没声明的动作不出现在命令面板里）。
    const { capabilities: batchCapabilities, run: runBatchAction } = useLibraryDirectoryActions(batchConfig, batchContext);
    useLibraryDirectorySurfaceRegistration({
        isInteractive,
        getState: () => {
            const coreActions = resolveDirectorySurfaceActions({
                capabilities: batchCapabilities,
                context: batchContext,
                displayItemCount: displayItems.length,
                selectedItemCount: selectedBatchItemIds.size,
                hasHideableItems,
            });
            return {
                directoryKey,
                availableActions: declaredHomeActions
                    ? filterDeclaredDirectorySurfaceActions(coreActions, declaredHomeActions)
                    : coreActions,
                displayItemCount: displayItems.length,
                selectedItemCount: selectedBatchItemIds.size,
                selectedTrackCount: batchContext.trackIds.length,
                visibilityMode,
            };
        },
        run: (action, input) => {
            switch (action) {
                case 'play-selection':
                    void runBatchAction('play');
                    return true;
                case 'enqueue-selection':
                    void runBatchAction('enqueue');
                    return true;
                case 'create-playlist': {
                    const name = input?.trim();
                    if (!name) return false;
                    void runBatchAction('create-playlist', name);
                    return true;
                }
                case 'remove-selection':
                    // 与面板按钮一样先确认；确认框在批量面板里（有选中时面板一定开着）。
                    setRemoveConfirmOpen(true);
                    return true;
                case 'select-all':
                    if (!showCutInPanel) openCutInPanel();
                    replaceBatchSelection(displayItems.map(item => String(item.id)));
                    return true;
                case 'clear-selection':
                    replaceBatchSelection([]);
                    return true;
                case 'manage-hidden':
                    if (!showCutInPanel) {
                        openCutInPanel();
                        setVisibilityMode('manage');
                    } else {
                        togglePlaylistEditMode();
                    }
                    return true;
            }
            return false;
        },
    });

    // Track responsive container size to scale grid card dimensions dynamically
    const [containerSize, setContainerSize] = useState(() => {
        if (typeof window === 'undefined') {
            return { width: 0, height: 0 };
        }
        return { width: window.innerWidth, height: window.innerHeight };
    });

    useEffect(() => {
        if (!isInteractive) return;
        const element = containerRef.current;
        if (!element) return;

        const updateContainerSize = () => {
            const nextWidth = element.clientWidth;
            const nextHeight = element.clientHeight;
            if (nextWidth <= 0 || nextHeight <= 0) return;

            setContainerSize((prev) => (
                prev.width === nextWidth && prev.height === nextHeight
                    ? prev
                    : { width: nextWidth, height: nextHeight }
            ));
        };

        updateContainerSize();

        if (typeof ResizeObserver === 'undefined') {
            window.addEventListener('resize', updateContainerSize);
            return () => window.removeEventListener('resize', updateContainerSize);
        }

        const observer = new ResizeObserver(() => {
            updateContainerSize();
        });
        observer.observe(element);

        return () => observer.disconnect();
    }, [isInteractive]);

    // Layout values for different container size breakpoints
    const layoutConfig = useMemo(() => {
        const width = containerSize.width;
        const box = width < 768
            ? { cardWidth: 180, cardHeight: 250, spacingX: 205, spacingY: 240, maxDistance: 420 }
            : width < 1440
                ? { cardWidth: 220, cardHeight: 290, spacingX: 250, spacingY: 280, maxDistance: 500 }
                : width < 2000
                    ? { cardWidth: 250, cardHeight: 330, spacingX: 285, spacingY: 320, maxDistance: 580 }
                    : { cardWidth: 280, cardHeight: 370, spacingX: 320, spacingY: 360, maxDistance: 660 };
        return isCar ? compactAndroidGridCardBox(box) : box;
    }, [isCar, containerSize.width]);

    // Dynamically calculate visible clipping radius centered on (0,0) viewport coordinates
    const clipRadius = useMemo(() => {
        const { width, height } = containerSize;
        const { cardWidth, cardHeight } = layoutConfig;
        const viewportRadius = Math.sqrt((width / 2) ** 2 + (height / 2) ** 2);
        const cardRadius = Math.sqrt(cardWidth ** 2 + cardHeight ** 2) / 2;
        return viewportRadius + cardRadius + (isCar ? 96 : 200);
    }, [isCar, containerSize, layoutConfig]);

    const cardFrameOptions = useMemo(() => ({
        clipRadius,
        maxDistance: layoutConfig.maxDistance,
        minOpacity: 0.28,
        lodStart: 0,
        lodEnd: 0,
        viewportWidth: containerSize.width,
        viewportHeight: containerSize.height,
        cardWidth: layoutConfig.cardWidth,
        cardHeight: layoutConfig.cardHeight,
        visibilityBuffer: 96,
        discreteActions: isCar,
    }), [isCar, clipRadius, containerSize, layoutConfig]);

    const renderRadius = useMemo(() => (
        clipRadius + Math.max(layoutConfig.spacingX, layoutConfig.spacingY) * (isCar ? 0.75 : 1.5)
    ), [isCar, clipRadius, layoutConfig.spacingX, layoutConfig.spacingY]);

    const renderRing = useMemo(() => (
        Math.ceil(renderRadius / Math.min(layoutConfig.spacingX, layoutConfig.spacingY)) + 1
    ), [layoutConfig.spacingX, layoutConfig.spacingY, renderRadius]);

    const dragX = useMotionValue(0);
    const dragY = useMotionValue(0);

    // Synchronize programmatic drag shifts with the scroll position tracker
    useEffect(() => {
        const syncWheelTarget = () => {
            wheelTargetRef.current = { x: dragX.get(), y: dragY.get() };
        };
        const unsubX = dragX.on('change', syncWheelTarget);
        const unsubY = dragY.on('change', syncWheelTarget);
        return () => {
            unsubX();
            unsubY();
        };
    }, [dragX, dragY]);



    useEffect(() => {
        focusedIndexRef.current = focusedIndex;
    }, [focusedIndex]);

    const {
        coords: baseCoords,
        renderedIndexes,
        renderedIndexesRef,
        updateRenderedIndexesForViewport,
    } = useFoliaHexViewport({
        itemCount: displayItems.length,
        spacingX: layoutConfig.spacingX,
        spacingY: layoutConfig.spacingY,
        renderRadius,
        renderRing,
        fallbackIndexRef: focusedIndexRef,
    });

    const dragBounds = useMemo(() => {
        if (baseCoords.length === 0) return { left: 0, right: 0, top: 0, bottom: 0 };

        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;

        baseCoords.forEach((c) => {
            if (c.baseX < minX) minX = c.baseX;
            if (c.baseX > maxX) maxX = c.baseX;
            if (c.baseY < minY) minY = c.baseY;
            if (c.baseY > maxY) maxY = c.baseY;
        });

        const bufferX = Math.max(0, containerSize.width / 2 - 2 * layoutConfig.spacingX);
        const bufferY = Math.max(0, containerSize.height / 2 - 2 * layoutConfig.spacingY);

        return {
            left: -maxX - bufferX,
            right: -minX + bufferX,
            top: -maxY - bufferY,
            bottom: -minY + bufferY,
        };
    }, [baseCoords, layoutConfig, containerSize]);

    // Handles mouse wheel events and animates viewport translation offsets
    const handleViewportWheel = useCallback((event: WheelEvent) => {
        if (useAndroidMosaic || !isInteractive || displayItems.length === 0 || event.ctrlKey) return;

        event.preventDefault();
        const deltaScale = (event.deltaMode === 1
            ? 32
            : event.deltaMode === 2
                ? Math.max(containerSize.height, 1)
                : 1) * 2.8;
        const horizontalDelta = event.shiftKey && Math.abs(event.deltaX) < 1
            ? event.deltaY
            : event.deltaX;
        const verticalDelta = event.shiftKey && Math.abs(event.deltaX) < 1
            ? 0
            : event.deltaY;

        const targetX = wheelTargetRef.current.x - horizontalDelta * deltaScale;
        const targetY = wheelTargetRef.current.y - verticalDelta * deltaScale;
        const clampedX = Math.max(dragBounds.left, Math.min(dragBounds.right, targetX));
        const clampedY = Math.max(dragBounds.top, Math.min(dragBounds.bottom, targetY));
        wheelTargetRef.current = { x: clampedX, y: clampedY };

        animate(dragX, clampedX, { type: 'spring', stiffness: 560, damping: 48, mass: 0.65 });
        animate(dragY, clampedY, { type: 'spring', stiffness: 560, damping: 48, mass: 0.65 });
    }, [containerSize.height, dragX, dragY, items.length, dragBounds, isInteractive, useAndroidMosaic]);

    useEffect(() => {
        const element = containerRef.current;
        if (!element) return;

        element.addEventListener('wheel', handleViewportWheel, { passive: false });
        return () => element.removeEventListener('wheel', handleViewportWheel);
    }, [handleViewportWheel]);

    // Keep the active focusedIndex centered when baseCoords changes on resize
    useEffect(() => {
        if (baseCoords.length > 0 && focusedIndex >= 0 && focusedIndex < baseCoords.length) {
            const targetX = -baseCoords[focusedIndex].baseX;
            const targetY = -baseCoords[focusedIndex].baseY;
            dragX.set(targetX);
            dragY.set(targetY);
            updateRenderedIndexesForViewport(targetX, targetY, true);
        }
    }, [baseCoords, updateRenderedIndexesForViewport]);

    /**
     * Recenter the honeycomb grid viewport on target item coordinate offset.
     */
    const centerOnIndex = (index: number, snap = true) => {
        if (index < 0 || index >= baseCoords.length) return;
        if (useAndroidMosaic) {
            setFocusedIndex(index); focusedIndexRef.current = index;
            setMosaicRevealTimes(times => times + 1);
            return;
        }
        const targetX = -baseCoords[index].baseX;
        const targetY = -baseCoords[index].baseY;

        if (pendingTimeoutRef.current) {
            clearTimeout(pendingTimeoutRef.current);
            pendingTimeoutRef.current = null;
        }
        setFocusedIndex(index);
        focusedIndexRef.current = index;
        lastUpdateRef.current = performance.now();
        updateRenderedIndexesForViewport(targetX, targetY, true);

        if (snap) {
            animate(dragX, targetX, { type: 'spring', stiffness: 220, damping: 28 });
            animate(dragY, targetY, { type: 'spring', stiffness: 220, damping: 28 });
        } else {
            dragX.set(targetX);
            dragY.set(targetY);
        }
    };

    // Restore the source Grid3D focus when opening the map, or use the first filtered result.
    const mosaicQueryKey = useAndroidMosaic ? `${visibilityMode}:${deferredSearchQuery}` : null;
    useEffect(() => {
        if (useAndroidMosaic) {
            // 筛选及管理视图改变需要重新定位；仅追加页面不能把用户拖动的镜头拉回去。
            if (!displayItems.length) { mosaicQueryRef.current = null; return; }
            if (mosaicQueryRef.current === mosaicQueryKey) return;
            mosaicQueryRef.current = mosaicQueryKey;
        }
        if (displayItems.length > 0) {
            centerOnIndex(
                resolveGridMapDisplayIndex(displayItems, initialFocusedItemRef.current),
                false,
            );
        }
    }, [displayItems.length, deferredSearchQuery, mosaicQueryKey]);

    useEffect(() => {
        updateRenderedIndexesForViewport(dragX.get(), dragY.get(), true);
    }, [dragX, dragY, updateRenderedIndexesForViewport]);

    const cardWrapperRefs = useRef<(HTMLDivElement | null)[]>([]);
    const cardFrameStyleCachesRef = useRef<(HexCardFrameStyleCache | undefined)[]>([]);

    // 回调不再随视口环的增减重建，让已挂载卡片的 memo 保留命中。
    const selectCardAtIndex = useCallback((index: number) => {
        const item = displayItems[index];
        // 拼贴墙自行拦截拖动后的点击，不能继承旧墙手势留下的禁止选择标记。
        if (!item || (!useAndroidMosaic && suppressSelectionRef.current)) return;
        if (batchConfig && showCutInPanel) { toggleBatchItemSelected(String(item.id)); return; }
        if (isPlaylistEditMode && isHideableDirectoryItem(item)) return;
        selectDisplayedItem(item, index);
    }, [displayItems, batchConfig, showCutInPanel, toggleBatchItemSelected, isPlaylistEditMode, selectDisplayedItem, useAndroidMosaic]);

    const memoizedCards = useMemo(() => {
        if (useAndroidMosaic) return [];
        return renderedIndexes.map((idx) => {
            const item = displayItems[idx];
            const coord = baseCoords[idx];
            if (!item || !coord) return null;

            const initialDx = dragX.get();
            const initialDy = dragY.get();
            const initialCenterX = coord.baseX + initialDx;
            const initialCenterY = coord.baseY + initialDy;
            const initialDist = Math.sqrt(initialCenterX * initialCenterX + initialCenterY * initialCenterY);
            const initialT = Math.min(initialDist / layoutConfig.maxDistance, 1);
            const initialScale = 1.1 - 0.65 * initialT;
            const initialOpacity = 1.0 - 0.72 * initialT;
            const initialZ = Math.round(50 - 49 * initialT);
            const initialFrame = isCar ? computeHexCardFrame(coord, initialDx, initialDy, cardFrameOptions) : undefined;

            return (
                <div
                    key={`map-${idx}-${item.id}`}
                    data-grid-map-item-id={String(item.id)}
                    ref={(el) => {
                        cardWrapperRefs.current[idx] = el;
                        cardFrameStyleCachesRef.current[idx] = el && initialFrame ? createHexCardFrameStyleCache(initialFrame) : undefined;
                    }}
                    className="absolute select-none pointer-events-auto"
                    style={{
                        transformOrigin: 'center center',
                        willChange: isCar ? undefined : 'transform, opacity',
                        contain: isCar ? 'layout style' : undefined,
                        display: initialFrame ? initialFrame.display || undefined : initialDist > clipRadius ? 'none' : undefined,
                        transform: initialFrame?.transform ?? `translate(${coord.baseX}px, ${coord.baseY}px) scale(${initialScale})`,
                        opacity: initialFrame?.opacity ?? (initialDist > clipRadius ? 0 : initialOpacity),
                        zIndex: initialFrame?.zIndex ?? initialZ,
                    }}
                >
                    <MapCard
                        item={item}
                        index={idx}
                        paused={!isInteractive}
                        isDaylight={isDaylight}
                        isPlaylistEditMode={isPlaylistEditMode}
                        isHidden={hiddenIds.has(String(item.id))}
                        isBatchMode={Boolean(batchConfig && showCutInPanel)}
                        isBatchSelected={selectedBatchItemIds.has(String(item.id))}
                        onTogglePlaylistHidden={isHideableDirectoryItem(item) && onTogglePlaylistHidden
                            ? onTogglePlaylistHidden
                            : undefined}
                        cardWidth={layoutConfig.cardWidth}
                        cardHeight={layoutConfig.cardHeight}
                        onSelect={selectCardAtIndex}
                    />
                </div>
            );
        });
    }, [
        renderedIndexes,
        displayItems,
        baseCoords,
        isDaylight,
        isPlaylistEditMode,
        hiddenIds,
        batchConfig,
        showCutInPanel,
        selectedBatchItemIds,
        toggleBatchItemSelected,
        onTogglePlaylistHidden,
        layoutConfig.cardWidth,
        layoutConfig.cardHeight,
        layoutConfig.maxDistance,
        clipRadius,
        selectDisplayedItem,
        isInteractive,
        isCar,
        useAndroidMosaic,
        cardFrameOptions,
        selectCardAtIndex,
    ]);

    useEffect(() => {
        return () => {
            if (pendingTimeoutRef.current) {
                clearTimeout(pendingTimeoutRef.current);
            }
        };
    }, []);

    /**
     * Centralized animation frame callback that coordinates translation,
     * scaling, opacity, and layering of all honeycomb grid cards dynamically.
     */
    useEffect(() => {
        if (useAndroidMosaic || !isInteractive) {
            dragX.stop();
            dragY.stop();
            if (pendingTimeoutRef.current) clearTimeout(pendingTimeoutRef.current);
            return;
        }
        let rafId: number | null = null;

        const motionOwner = {};
        let previousX = dragX.get(), previousY = dragY.get();

        const updateFocusedIndexThrottled = (newIndex: number) => {
            if (pendingTimeoutRef.current) {
                clearTimeout(pendingTimeoutRef.current);
                pendingTimeoutRef.current = null;
            }

            const now = performance.now();
            const timeSinceLast = now - lastUpdateRef.current;

            if (timeSinceLast >= 200) {
                setFocusedIndex(newIndex);
                focusedIndexRef.current = newIndex;
                lastUpdateRef.current = now;
            } else {
                const remaining = 200 - timeSinceLast;
                pendingTimeoutRef.current = setTimeout(() => {
                    setFocusedIndex(newIndex);
                    focusedIndexRef.current = newIndex;
                    lastUpdateRef.current = performance.now();
                }, remaining);
            }
        };

        const renderCards = () => {
            rafId = null;
            const dx = dragX.get();
            const dy = dragY.get();
            const { maxDistance } = layoutConfig;
            updateRenderedIndexesForViewport(dx, dy);

            let closestIdx = focusedIndexRef.current;
            let minDistSq = Infinity;
            const activeIndexes = renderedIndexesRef.current;

            for (let activeIndex = 0; activeIndex < activeIndexes.length; activeIndex++) {
                const i = activeIndexes[activeIndex];
                const coord = baseCoords[i];
                if (!coord) continue;
                const cx = coord.baseX + dx;
                const cy = coord.baseY + dy;
                const distSq = cx * cx + cy * cy;

                if (distSq < minDistSq) {
                    minDistSq = distSq;
                    closestIdx = i;
                }

                const el = cardWrapperRefs.current[i];
                if (!el) continue;

                if (isCar) {
                    const cache = cardFrameStyleCachesRef.current[i] ?? {};
                    cardFrameStyleCachesRef.current[i] = cache;
                    applyHexCardFrameStyles(el, computeHexCardFrame(coord, dx, dy, cardFrameOptions), cache);
                    continue;
                }

                const dist = Math.sqrt(distSq);

                if (dist > clipRadius) {
                    el.style.display = 'none';
                    continue;
                }

                el.style.display = '';
                const t = Math.min(dist / maxDistance, 1);
                const scale = 1.1 - 0.65 * t;
                const opac = 1.0 - 0.72 * t;
                const z = Math.round(50 - 49 * t);

                el.style.transform = `translate(${coord.baseX}px, ${coord.baseY}px) scale(${scale})`;
                el.style.opacity = String(opac);
                el.style.zIndex = String(z);
            }

            updateFocusedIndexThrottled(closestIdx);
        };

        const update = () => {
            // change 覆盖手势、惯性和程序定位；首次绘制、卡片换批但未平移时不阻塞补图。
            const dx = dragX.get(), dy = dragY.get();
            if (isCar && (dx !== previousX || dy !== previousY)) markAndroidLibraryMotion(motionOwner);
            previousX = dx; previousY = dy;
            // 平移由 Motion 的原生帧驱动；车机卡片必须同帧更新，不能再经过歌词的全局限帧队列。
            if (isCar) { frame.render(renderCards, false, true); return; }
            if (rafId === null) rafId = requestAnimationFrame(renderCards);
        };

        update();

        const unsubX = dragX.on('change', update);
        const unsubY = dragY.on('change', update);
        return () => {
            unsubX();
            unsubY();
            cancelFrame(renderCards);
            if (rafId !== null) cancelAnimationFrame(rafId);
            releaseAndroidLibraryMotion(motionOwner);
        };
    }, [isCar, useAndroidMosaic, isInteractive, dragX, dragY, baseCoords, layoutConfig, clipRadius, cardFrameOptions, updateRenderedIndexesForViewport]);


    // Automatically focus the grid map container on mount / when becoming interactive,
    // and when closing child panels, so keyboard navigation works immediately
    // without requiring a pointer click after opening from a trigger button.
    // A panel toggle clicked with the mouse keeps focus on itself, and the keydown guard ignores
    // buttons, so focus is taken back from anything except typing and windows that own the keyboard.
    useEffect(() => {
        if (!isInteractive || showSidePanel || showCutInPanel) return;

        const focusContainer = () => {
            const active = document.activeElement;
            if (
                active instanceof HTMLElement
                && (isTextEntryTarget(active) || Boolean(active.closest('[data-folia-keyboard-window="true"]')))
            ) return;
            containerRef.current?.focus({ preventScroll: true });
        };

        const rafId = requestAnimationFrame(focusContainer);
        return () => {
            cancelAnimationFrame(rafId);
        };
    }, [isInteractive, showCutInPanel, showSidePanel]);

    const closeLocalLayer = useCallback(() => {
        const action = resolveGridMapEscapeAction({ searchQuery, showSidePanel, showCutInPanel, isPlaylistEditMode });
        switch (action) {
            case 'clear-search': setSearchQuery(''); break;
            case 'close-side-panel': setShowSidePanel(false); break;
            case 'close-cut-in-panel': closeCutInPanel(); break;
            case 'exit-playlist-edit': setVisibilityMode('browse'); break;
            case 'navigate-back': return false;
        }
        return true;
    }, [closeCutInPanel, isPlaylistEditMode, searchQuery, setSearchQuery, setVisibilityMode, showCutInPanel, showSidePanel]);
    const closeLocalLayerRef = useRef(closeLocalLayer);
    closeLocalLayerRef.current = closeLocalLayer;
    const hasLocalLayer = Boolean(searchQuery.trim() || showSidePanel || showCutInPanel || isPlaylistEditMode);

    useEffect(() => {
        if (!isCar || !embedded || !isInteractive || !hasLocalLayer) return;
        const previous = window.__foliaCarClosePopup;
        let available = true;
        // 墙本身属于首页：原生返回只逐层关闭其列表、筛选和管理，随后交还 App 历史。
        const closePopup = () => {
            if (!available || hasBlockingWindow()) return false;
            return closeLocalLayerRef.current();
        };
        window.__foliaCarClosePopup = closePopup;
        return () => {
            available = false;
            if (window.__foliaCarClosePopup === closePopup) window.__foliaCarClosePopup = previous;
        };
    }, [embedded, hasLocalLayer, isCar, isInteractive]);

    useEffect(() => {
        if (!isInteractive) return;

        const handleEscape = (event: KeyboardEvent) => {
            const target = event.target;
            if (
                target instanceof HTMLInputElement ||
                target instanceof HTMLTextAreaElement ||
                (target instanceof HTMLElement && target.isContentEditable)
            ) {
                return;
            }

            // Auto-repeat would walk the whole ladder and drop out of the map; a window above
            // (settings, dialogs, the palette overlay) owns its own Escape.
            if (event.key !== 'Escape' || event.repeat || hasBlockingWindow()) {
                return;
            }

            event.preventDefault();
            event.stopPropagation();
            if (!closeLocalLayer()) onBack();
        };

        window.addEventListener('keydown', handleEscape);
        return () => window.removeEventListener('keydown', handleEscape);
    }, [closeLocalLayer, isInteractive, onBack]);

    return (
        <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            data-grid-directory-wall={embedded ? '' : undefined}
            className={`${embedded ? 'absolute inset-0' : 'fixed inset-0 z-[110]'} overflow-hidden select-none`}
            style={{
                backgroundColor: embedded ? 'transparent' : isDaylight ? 'rgba(250, 249, 246, 0.95)' : 'rgba(9, 9, 11, 0.95)',
                color: 'var(--text-primary)',
                backdropFilter: embedded ? undefined : 'blur(24px)'
            }}
        >
            {/* Top Floating Glass Header */}
            <div data-car-home-wall-toolbar={embedded ? '' : undefined} className="absolute top-0 left-0 right-0 flex items-center justify-between px-6 py-5 z-[70] bg-gradient-to-b from-black/10 to-transparent">
                {!embedded && <button
                    onClick={onBack}
                    className="w-10 h-10 rounded-full flex items-center justify-center transition-all pointer-events-auto shadow-lg hover:scale-105 active:scale-95"
                    style={{
                        backgroundColor: isDaylight ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.08)',
                        backdropFilter: 'blur(8px)',
                    }}
                >
                    <ChevronLeft size={20} />
                </button>}

                <button
                    type="button"
                    aria-expanded={showCutInPanel}
                    disabled={!hasCutInPanel}
                    onClick={() => {
                        if (showCutInPanel) {
                            closeCutInPanel();
                        } else {
                            openCutInPanel();
                        }
                    }}
                    className="group/grid-title text-center flex flex-col items-center select-none pointer-events-auto cursor-pointer hover:scale-[1.01] active:scale-98 transition-all px-5 py-2 rounded-2xl backdrop-blur-md disabled:cursor-default disabled:hover:scale-100"
                    style={{
                        backgroundColor: 'color-mix(in srgb, var(--bg-color) 20%, transparent)',
                        color: 'var(--text-primary)',
                    }}
                >
                    <h2 className="flex items-center justify-center gap-1.5 text-lg font-bold tracking-tight">
                        {title}
                        {hasCutInPanel && <GridPanelToggleIndicator isOpen={showCutInPanel} />}
                    </h2>
                    {subtitle && <p className="text-xs opacity-50 mt-0.5">{subtitle}</p>}
                </button>

                {embedded ? (
                    <button type="button" onClick={() => setShowSidePanel(true)} aria-expanded={showSidePanel} aria-label={t('playlist.viewCollections')} className="flex h-12 min-w-12 items-center justify-center gap-2 rounded-full bg-zinc-500/15 px-4 text-sm font-semibold">
                        <List size={20} />{t('car.trackList', '列表')}
                    </button>
                ) : <div className="w-10 h-10" />}
            </div>

            {/* Honeycomb Drag/Viewport Canvas Area */}
            <div
                ref={containerRef}
                onPointerDown={(event) => {
                    if (useAndroidMosaic || !isInteractive) return;
                    if (event.button !== 0) return; // 仅限鼠标左键或主要指针拖动

                    const target = event.target as HTMLElement;
                    // 如果点击了按钮、输入框、链接等，则不触发拖动
                    if (
                        target.closest('button') ||
                        target.closest('input') ||
                        target.closest('a') ||
                        target.closest('textarea') ||
                        target.closest('.theme-glass-panel')
                    ) {
                        return;
                    }

                    suppressSelectionRef.current = false;
                    dragControls.start(event);
                }}
                tabIndex={-1}
                className="absolute inset-0 flex items-center justify-center cursor-grab active:cursor-grabbing overflow-hidden focus:outline-none"
                style={{ touchAction: 'none' }}
            >

                {displayItems.length === 0 ? (
                    <div className="opacity-40 text-sm font-sans">
                        {deferredSearchQuery.trim().length > 0
                            ? (t('home.gridSearchNoResults') || 'No matching cards')
                            : (t('home.loadingLibrary') || 'No items found')}
                    </div>
                ) : useAndroidMosaic ? (
                    <div className="absolute inset-x-0 bottom-0 top-24">
                        <AndroidMosaicWall
                            items={displayItems} focusedIndex={focusedIndex} revealTimes={mosaicRevealTimes} paused={!isInteractive || showSidePanel}
                            onFocusedIndexChange={setFocusedIndex} onSelect={selectCardAtIndex}
                            onToggleHidden={isPlaylistEditMode && onTogglePlaylistHidden ? index => onTogglePlaylistHidden(displayItems[index]) : undefined}
                            isHidden={isPlaylistEditMode ? index => isHideableDirectoryItem(displayItems[index]) ? hiddenIds.has(String(displayItems[index].id)) : undefined : undefined}
                            isSelected={batchConfig && showCutInPanel ? index => selectedBatchItemIds.has(String(displayItems[index].id)) : undefined}
                        />
                    </div>
                ) : (
                    <motion.div
                        data-grid-map-canvas
                        data-car-wall-canvas={embedded ? 'directory' : undefined}
                        drag
                        dragListener={false}
                        dragControls={dragControls}
                        dragConstraints={dragBounds}
                        dragElastic={0.05}
                        dragTransition={{ power: 0.16, timeConstant: 220 }}
                        onDragStart={() => {
                            suppressSelectionRef.current = false;
                        }}
                        onDrag={(_, info) => {
                            if (shouldSuppressGridMapSelection(info.offset.x, info.offset.y)) {
                                suppressSelectionRef.current = true;
                            }
                        }}
                        onDragEnd={(_, info) => {
                            suppressSelectionRef.current = shouldSuppressGridMapSelection(
                                info.offset.x,
                                info.offset.y,
                            );
                        }}
                        style={{ x: dragX, y: dragY, background: 'rgba(0,0,0,0)', touchAction: 'none' }}
                        className="absolute inset-0 flex items-center justify-center cursor-grab active:cursor-grabbing bg-transparent"
                    >
                        {memoizedCards}
                    </motion.div>
                )}
            </div>

            <AnimatePresence>
                {showCutInPanel && hasCutInPanel && (
                    <motion.div
                        data-car-directory-panel={embedded ? '' : undefined}
                        initial={{ opacity: 0, x: -60, scale: 0.95 }}
                        animate={{ opacity: 1, x: 0, scale: 1 }}
                        exit={{ opacity: 0, x: -60, scale: 0.95 }}
                        transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                        className="absolute left-6 top-24 w-80 rounded-3xl z-[80] flex flex-col p-6 shadow-2xl border backdrop-blur-2xl pointer-events-auto theme-glass-panel"
                        style={{ bottom: bottomBarPanelBottomPx }}
                    >
                        {batchConfig ? (
                            <GridMapBatchPanel
                                title={title}
                                context={batchContext}
                                totalItemCount={displayItems.length}
                                searchQuery={deferredSearchQuery}
                                displayItems={displayItems}
                                selectedItemIds={selectedBatchItemIds}
                                config={batchConfig}
                                isDaylight={isDaylight}
                                onToggleSelectAll={(selected) => replaceBatchSelection(
                                    selected ? displayItems.map(item => String(item.id)) : [],
                                )}
                                onSetItemsSelected={setBatchItemsSelected}
                                isRemoveConfirmOpen={isRemoveConfirmOpen}
                                onRemoveConfirmOpenChange={setRemoveConfirmOpen}
                            />
                        ) : (
                            <>
                                <div
                                    className="relative mb-4 aspect-square shrink-0 overflow-hidden rounded-2xl shadow-lg"
                                    style={{
                                        background: `linear-gradient(145deg, ${theme.primaryColor}, ${theme.accentColor})`,
                                    }}
                                >
                                    <div
                                        className="absolute inset-0 opacity-60"
                                        style={{
                                            background: `radial-gradient(circle at 20% 15%, ${theme.secondaryColor}, transparent 58%)`,
                                        }}
                                    />
                                    <div className="absolute inset-0 bg-black/15" />
                                </div>
                                <div className="min-w-0">
                                    <h3 className="line-clamp-2 text-xl font-bold leading-snug">{title}</h3>
                                    <p className="mt-1.5 text-[10px] opacity-40">{t('home.playlists')}</p>
                                </div>
                                <div
                                    className="mt-auto space-y-2 border-t pt-4"
                                    style={{ borderTopColor: 'color-mix(in srgb, var(--text-primary) 12%, transparent)' }}
                                >
                            {isPlaylistEditMode && (
                                <button
                                    type="button"
                                    onClick={toggleHiddenOnly}
                                    className={`w-full rounded-full py-2.5 text-xs font-semibold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                                        showHiddenPlaylistsOnly
                                            ? 'bg-black/10 dark:bg-white/10'
                                            : 'bg-zinc-800/10 dark:bg-zinc-100/10 hover:bg-zinc-900 hover:text-zinc-100 dark:hover:bg-zinc-100 dark:hover:text-zinc-900'
                                    }`}
                                >
                                    <ListFilter size={14} />
                                    {showHiddenPlaylistsOnly ? t('home.showAllPlaylists') : t('home.showHiddenPlaylistsOnly')}
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={togglePlaylistEditMode}
                                className={`w-full rounded-full py-2.5 text-xs font-semibold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                                    isPlaylistEditMode
                                        ? 'bg-red-500/20 text-red-500 border border-red-500/30'
                                        : 'bg-zinc-800/10 dark:bg-zinc-100/10 hover:bg-zinc-900 hover:text-zinc-100 dark:hover:bg-zinc-100 dark:hover:text-zinc-900'
                                }`}
                            >
                                {isPlaylistEditMode ? <EyeOff size={14} /> : <Eye size={14} />}
                                {isPlaylistEditMode ? t('home.finishHidingPlaylists') : t('home.hidePlaylists')}
                            </button>
                                </div>
                            </>
                        )}
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Bottom Right Floating Button */}
            {items.length > 0 && (
                <GridListSearchButton
                    isDaylight={isDaylight}
                    accentColor={theme.accentColor}
                    listTitle={t('playlist.viewCollections') || 'View Collections'}
                    searchTitle={t('home.gridSearchPlaceholder')}
                    onOpenList={() => setShowSidePanel(true)}
                />
            )}

            {/* Collections Cut-in Side Panel */}
            <SidePanelList
                isOpen={showSidePanel}
                onClose={() => setShowSidePanel(false)}
                title={title || 'Collections'}
                items={displayItems}
                itemHeight={60}
                isDaylight={isDaylight}
                focusedIndex={focusedIndex}
                renderItem={(item, index, style) => (
                    <CollectionListItem
                        key={`${item.id}-${index}`}
                        item={item}
                        index={index}
                        style={style}
                        isActive={index === focusedIndex}
                        onClick={() => {
                            selectDisplayedItem(item, index);
                            setShowSidePanel(false);
                        }}
                    />
                )}
            />
        </motion.div>
    );
};

export default GridMap;
