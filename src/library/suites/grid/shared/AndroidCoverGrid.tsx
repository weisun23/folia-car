import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Disc, Plus, X } from 'lucide-react';
import { List, type ListImperativeAPI, type RowComponentProps } from 'react-window';
import { useTranslation } from 'react-i18next';
import type { GridItem } from './polaroidCardParts';
import { useAndroidCachedCover } from '../../../../hooks/useAndroidCachedCover';

// 车机专用矩形封面网格，复用 react-window 按行虚拟化，全部条目始终可滚动访问。
export type CoverItem = Pick<GridItem, 'id' | 'name' | 'coverUrl' | 'description' | 'subtitle' | 'rawTrack'>;

export interface AndroidCoverGridProps {
    items: readonly CoverItem[];
    focusedIndex?: number;
    /** 探索页换栏目后只在首次测得非空网格时恢复，不干预后续滚动和追加。 */
    initialScrollTop?: number;
    revealTimes?: number;
    onSelect: (index: number) => void;
    onFocusedIndexChange?: (index: number) => void;
    onAddToQueue?: (index: number) => void;
    onRemove?: (index: number) => void;
    isUnavailable?: (index: number) => boolean;
    /** 页面隐藏时暂停封面排队，保留已加载的图片。 */
    paused?: boolean;
}

interface CoverRowProps extends AndroidCoverGridProps { columns: number; cardWidth: number; compact: boolean }

const CoverTile = React.memo(({ item, index, cardWidth, compact, focusedIndex, onSelect, onFocusedIndexChange, onAddToQueue, onRemove, isUnavailable, paused = false }: {
    item: CoverItem; index: number; cardWidth: number; compact: boolean;
} & Omit<AndroidCoverGridProps, 'items' | 'revealTimes'>) => {
    const { t } = useTranslation();
    const cover = useAndroidCachedCover(item.coverUrl, true, item.rawTrack, paused);
    const unavailable = isUnavailable?.(index) ?? false;
    return (
        <div data-car-cover-card data-car-cover-index={index} className={compact ? 'flex min-w-0 shrink-0 items-center' : 'min-w-0 shrink-0'} style={{ width: cardWidth }}>
            <button
                type="button"
                disabled={unavailable}
                onClick={() => { onFocusedIndexChange?.(index); onSelect(index); }}
                onFocus={() => onFocusedIndexChange?.(index)}
                aria-current={focusedIndex === index ? 'true' : undefined}
                className={compact ? 'flex min-w-0 flex-1 items-center gap-2 overflow-hidden rounded-xl text-left disabled:opacity-40' : 'block w-full overflow-hidden rounded-xl text-left disabled:opacity-40'}
                style={compact ? { height: 64 } : undefined}
            >
                <span className="relative flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-zinc-500/15" style={{ width: compact ? 48 : '100%', height: compact ? 48 : cardWidth }}>
                    {cover ? <img src={cover} alt="" decoding="async" draggable={false} className="h-full w-full object-cover" /> : <Disc size={40} className="opacity-30" />}
                </span>
                {compact ? (
                    <span className="min-w-0 flex-1">
                        <span data-car-cover-title className="block truncate text-base font-semibold leading-6">{item.name}</span>
                        <span className="block truncate text-sm opacity-65">{item.description || item.subtitle}</span>
                    </span>
                ) : <span data-car-cover-title className="mt-2 block truncate text-base font-semibold leading-6">{item.name}</span>}
            </button>
            <div className={compact ? 'flex shrink-0 items-center' : 'flex h-8 min-w-0 items-center gap-1'}>
                {!compact && <span className="min-w-0 flex-1 truncate text-sm opacity-65">{item.description || item.subtitle}</span>}
                {onRemove ? (
                    <button type="button" onClick={() => onRemove(index)} className={`flex shrink-0 items-center justify-center rounded-full text-red-500 ${compact ? 'h-12 w-12' : 'h-10 w-10'}`} aria-label={t('car.removeTrack', '移除歌曲')}>
                        <X size={20} />
                    </button>
                ) : onAddToQueue && !unavailable && (
                    <button type="button" onClick={() => onAddToQueue(index)} className={`flex shrink-0 items-center justify-center rounded-full ${compact ? 'h-12 w-12' : 'h-10 w-10'}`} aria-label={t('navidrome.addToQueue')}>
                        <Plus size={20} />
                    </button>
                )}
            </div>
        </div>
    );
});

const CoverRow = ({ index: row, style, ariaAttributes, columns, cardWidth, compact, items, ...callbacks }: RowComponentProps<CoverRowProps>) => (
    <div {...ariaAttributes} style={{ ...style, display: 'flex', gap: 12, padding: '0 12px 12px', boxSizing: 'border-box' }}>
        {Array.from({ length: Math.min(columns, items.length - row * columns) }, (_, column) => {
            const index = row * columns + column;
            return <CoverTile key={items[index].id} item={items[index]} index={index} cardWidth={cardWidth} compact={compact} {...callbacks} />;
        })}
    </div>
);

/** 仅挂载视口行及一行缓冲，不依赖蜂窝 transform、层叠或 hover 操作。 */
export const AndroidCoverGrid = (props: AndroidCoverGridProps) => {
    const [{ width, height }, setSize] = useState({ width: 0, height: 0 });
    const listRef = useRef<ListImperativeAPI | null>(null);
    const columns = Math.max(2, Math.ceil((width - 12) / 232));
    const cardWidth = Math.max(1, (width - 24 - (columns - 1) * 12) / columns);
    // 横屏短窗的剩余空间可能只有80px；按真实列表高度改横卡，让第一行完整可点。
    const compact = height > 0 && height < cardWidth + 78;
    const rowProps = useMemo(() => ({ ...props, columns, cardWidth, compact }), [props, columns, cardWidth, compact]);
    const { focusedIndex, revealTimes = 0, items } = props;
    const restored = useRef(false);
    useLayoutEffect(() => {
        const element = listRef.current?.element;
        if (restored.current || !element || !width || !height || !items.length) return;
        restored.current = true;
        if (props.initialScrollTop) element.scrollTop = props.initialScrollTop;
    }, [width, height, items.length, props.initialScrollTop]);
    useEffect(() => {
        // 探索页追加下一批时没有指定定位目标，保持当前滚动位置。
        if (!width || items.length === 0 || focusedIndex === undefined) return;
        const index = Math.min(items.length - 1, Math.max(0, focusedIndex));
        listRef.current?.scrollToRow({ index: Math.floor(index / columns), align: 'smart', behavior: 'auto' });
    }, [focusedIndex, revealTimes, columns, width, compact, items.length]);
    return (
        <div data-car-cover-grid data-wheel-scroll-region data-car-cover-columns={columns} className="relative h-full min-h-0 w-full" style={{ touchAction: 'pan-y' }}>
            <List
                listRef={listRef}
                rowComponent={CoverRow}
                rowProps={rowProps}
                rowCount={width ? Math.ceil(items.length / columns) : 0}
                rowHeight={compact ? 76 : cardWidth + 78}
                overscanCount={1}
                onResize={size => setSize(previous => previous.width === size.width && previous.height === size.height ? previous : size)}
                style={{ height: '100%', width: '100%', overflowX: 'hidden', touchAction: 'pan-y' }}
            />
        </div>
    );
};
