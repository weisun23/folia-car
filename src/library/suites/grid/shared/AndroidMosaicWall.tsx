import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { animate, motion, useMotionValue } from 'framer-motion';
import { Check, Disc, Eye, EyeOff, Plus, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { markAndroidLibraryMotion, releaseAndroidLibraryMotion, useAndroidCachedCover } from '../../../../hooks/useAndroidCachedCover';
import { androidLibraryMoving } from '../../../../stores/motionSignals';
import type { AndroidCoverGridProps, CoverItem } from './AndroidCoverGrid';
import { getMosaicCard, getMosaicVisibleIndexes } from './androidMosaicLayout';

// Android可选四向拼贴墙：官方静态模板、视口挂载与现有曲库业务回调共用同一数据顺序。
interface AndroidMosaicWallProps extends AndroidCoverGridProps {
    /** 目录管理复用宿主的显隐操作；undefined表示该条目不提供显隐。 */
    onToggleHidden?: (index: number) => void;
    isHidden?: (index: number) => boolean | undefined;
    /** 目录批选的当前状态，选择动作仍由原onSelect处理。 */
    isSelected?: (index: number) => boolean;
}

const MosaicTile = React.memo(({ item, index, unit, focusedIndex, onFocusedIndexChange, onSelect, onAddToQueue, onRemove, isUnavailable, paused, onToggleHidden, isHidden, isSelected }: {
    item: CoverItem; index: number; unit: number;
} & Omit<AndroidMosaicWallProps, 'items' | 'revealTimes'>) => {
    // 只传稳定标量；父墙每次生成新rect会让memo失效，移动一格也重渲染全部可见卡片。
    const rect = getMosaicCard(index, unit);
    const { t } = useTranslation();
    const cover = useAndroidCachedCover(item.coverUrl, true, item.rawTrack, paused);
    const unavailable = isUnavailable?.(index) ?? false;
    const action = onRemove ?? (!unavailable ? onAddToQueue : undefined);
    const hidden = isHidden?.(index);
    const selected = isSelected?.(index);
    return (
        <div data-car-mosaic-card data-car-cover-index={index} className="absolute overflow-hidden rounded-xl bg-zinc-800 text-white" style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height, opacity: selected === false ? 0.35 : 1 }}>
            <button data-car-mosaic-select type="button" disabled={unavailable} aria-current={focusedIndex === index ? 'true' : undefined} aria-pressed={selected} onClick={() => { onFocusedIndexChange?.(index); onSelect(index); }} className="relative block h-full w-full overflow-hidden text-left disabled:opacity-40">
                {cover ? <img src={cover} alt="" draggable={false} decoding="async" className="absolute inset-0 h-full w-full object-cover" /> : <Disc size={32} className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 opacity-30" />}
                <span className="absolute inset-0" style={{ background: 'linear-gradient(180deg, rgba(0,0,0,.28), transparent 38%, rgba(0,0,0,.84))' }} />
                <span className="absolute left-2 top-2 text-xs font-semibold" style={{ textShadow: '0 1px 3px #000' }}>{String(index + 1).padStart(3, '0')}</span>
                {selected !== undefined && <span className="absolute right-3 top-3 flex h-6 w-6 items-center justify-center rounded-full bg-black/60">{selected ? <Check size={18} /> : <X size={18} />}</span>}
                <span className="absolute inset-x-2 bottom-2 min-w-0">
                    <span className="block truncate text-sm font-semibold leading-5">{item.name}</span>
                    <span className="block truncate text-xs leading-4 opacity-80">{item.description || item.subtitle}</span>
                </span>
            </button>
            {action && <button type="button" onClick={() => action(index)} aria-label={onRemove ? t('car.removeTrack', '移除歌曲') : t('navidrome.addToQueue')} className="absolute right-0 top-0 flex h-12 w-12 items-center justify-center" style={{ background: 'linear-gradient(225deg, rgba(0,0,0,.55), transparent)' }}>{onRemove ? <X size={20} /> : <Plus size={20} />}</button>}
            {onToggleHidden && hidden !== undefined && <button type="button" onClick={() => onToggleHidden(index)} aria-label={t(hidden ? 'home.showPlaylist' : 'home.hidePlaylist')} className="absolute right-0 top-0 flex h-12 w-12 items-center justify-center bg-black/55">{hidden ? <EyeOff size={20} /> : <Eye size={20} />}</button>}
        </div>
    );
});

/** 连续位移由Motion直接驱动画布，React只在可见索引真正变化时更新有限卡片。 */
export const AndroidMosaicWall = ({ items, focusedIndex = 0, revealTimes = 0, paused = false, ...callbacks }: AndroidMosaicWallProps) => {
    const host = useRef<HTMLDivElement>(null);
    const owner = useRef({}).current;
    const x = useMotionValue(0), y = useMotionValue(0);
    const [{ width, height }, setSize] = useState({ width: 0, height: 0 });
    const [visible, setVisible] = useState<number[]>([]);
    const visibleRef = useRef<number[]>([]);
    const suppressed = useRef(false);
    const pointerStart = useRef({ x: 0, y: 0 });
    const unit = Math.max(44, Math.min(64, width / 18));
    const countRef = useRef(items.length); countRef.current = items.length;
    const ring = Math.ceil((Math.sqrt(Math.ceil(items.length / 12)) - 1) / 2);
    const bounds = { left: -(ring + 1) * 12 * unit + width / 2, right: ring * 12 * unit + width / 2, top: -(ring + 1) * 8 * unit + height / 2, bottom: ring * 8 * unit + height / 2 };

    useLayoutEffect(() => {
        const node = host.current;
        if (!node) return;
        const measure = () => setSize(previous => previous.width === node.clientWidth && previous.height === node.clientHeight ? previous : { width: node.clientWidth, height: node.clientHeight });
        measure();
        const observer = new ResizeObserver(measure); observer.observe(node);
        return () => observer.disconnect();
    }, []);

    // 追加只刷新可见槽，不重置镜头；设置开合也不会重跑定位。
    useLayoutEffect(() => {
        if (!width || !height || !countRef.current) return;
        const card = getMosaicCard(Math.min(countRef.current - 1, Math.max(0, focusedIndex)), unit);
        x.set(width / 2 - card.x - card.width / 2); y.set(height / 2 - card.y - card.height / 2);
    }, [focusedIndex, revealTimes, width, height, unit, x, y]);

    useEffect(() => {
        if (paused || !width || !height) { x.stop(); y.stop(); releaseAndroidLibraryMotion(owner); return; }
        let renderedOrigin: { x: number; y: number } | null = null;
        let needsTrim = false;
        const updateVisible = (moving: boolean) => {
            const viewportX = -x.get(), viewportY = -y.get();
            // 复用已有96px缓冲，平移64px内不拆装卡片；仍余32px安全边缘，尺寸或页长变化会重置。
            if (moving && renderedOrigin && Math.abs(viewportX - renderedOrigin.x) <= 64 && Math.abs(viewportY - renderedOrigin.y) <= 64) return;
            renderedOrigin = { x: viewportX, y: viewportY };
            needsTrim = moving;
            const previous = visibleRef.current;
            const viewport = { x: viewportX, y: viewportY, width, height };
            const next = getMosaicVisibleIndexes(countRef.current, unit, viewport, moving ? previous : undefined);
            if (previous.length === next.length && previous.every((index, i) => index === next[i])) return;
            visibleRef.current = next; setVisible(next);
        };
        updateVisible(false);
        const changed = () => { markAndroidLibraryMotion(owner); updateVisible(true); };
        const stopX = x.on('change', changed), stopY = y.on('change', changed);
        // 复用补图队列的停稳信号，撤下途经卡片，避免为已滑走的封面继续排队。
        const stopMotion = androidLibraryMoving.on('change', moving => { if (!moving && needsTrim) updateVisible(false); });
        return () => { stopMotion(); stopX(); stopY(); x.stop(); y.stop(); releaseAndroidLibraryMotion(owner); };
    }, [paused, width, height, unit, items.length, owner, x, y]);

    return (
        <div ref={host} data-car-mosaic-wall data-wheel-scroll-region className="relative h-full min-h-0 w-full overflow-hidden select-none" style={{ touchAction: 'none', pointerEvents: paused ? 'none' : undefined }}
            onPointerDownCapture={event => { suppressed.current = false; pointerStart.current = { x: event.clientX, y: event.clientY }; }}
            onPointerMoveCapture={event => { if (event.buttons && Math.hypot(event.clientX - pointerStart.current.x, event.clientY - pointerStart.current.y) > 8) suppressed.current = true; }}
            onClickCapture={event => { if (suppressed.current || paused) { event.preventDefault(); event.stopPropagation(); } }}
            onWheel={event => {
                event.stopPropagation(); if (paused || event.ctrlKey) return;
                animate(x, Math.max(bounds.left, Math.min(bounds.right, x.get() - event.deltaX)), { duration: 0.18 });
                animate(y, Math.max(bounds.top, Math.min(bounds.bottom, y.get() - event.deltaY)), { duration: 0.18 });
            }}>
            <motion.div data-car-mosaic-canvas drag dragListener={!paused} dragConstraints={bounds} dragElastic={0.04} dragTransition={{ power: 0.16, timeConstant: 220 }} onDragStart={() => { suppressed.current = true; }} style={{ x, y, touchAction: 'none' }} className="absolute inset-0 cursor-grab active:cursor-grabbing">
                {visible.map(index => {
                    const item = items[index];
                    return item && <MosaicTile key={`${item.id}-${index}`} item={item} index={index} unit={unit} focusedIndex={focusedIndex} paused={paused} {...callbacks} />;
                })}
            </motion.div>
        </div>
    );
};
