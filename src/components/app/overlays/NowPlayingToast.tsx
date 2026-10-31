import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Music } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Theme } from '../../../types';
import { usePlayerBottomBarBottomPx } from '../../../hooks/usePlayerBottomBarBottomPx';
import { usePlayerOverlayObstacle } from '../../../hooks/usePlayerOverlayLayout';
import { useNowPlayingCardLayoutStore } from './now-playing-toast/nowPlayingCardLayoutStore';
import { useNowPlayingCardPosition } from './now-playing-toast/useNowPlayingCardPosition';
import { NowPlayingCardPositioner } from './now-playing-toast/NowPlayingCardPositioner';

// src/components/app/overlays/NowPlayingToast.tsx
// 播放器与 Lattice 上的 now playing 卡片（playing-toast 样式：圆角 2xl、44px 封面、底部滑入），默认在左下角，
// 位置可在设置或命令面板里拖动调整（见 now-playing-toast/useNowPlayingCardPosition.ts）。
// 歌名上方带 "正在播放 / 接下来播放" 标签。
// 显示模式：auto=显示 timeoutSec 秒后淡出（换歌重新计时），always=常驻，never=不渲染。
// isNextUp=自动切歌预览（automix 混合或普通曲目结束倒计时）：强制显示下一首并挂
// "接下来播放" 标签，切完后翻回 "正在播放"。
export type StageTrackPillMode = 'auto' | 'always' | 'never';

export interface NowPlayingToastSong {
    title: string;
    artist: string | null;
    coverUrl: string | null;
}

type NowPlayingToastProps = {
    song: NowPlayingToastSong;
    trackKey: string;
    isDaylight: boolean;
    /** 显示模式：auto=限时，always=常驻，never=不渲染 */
    mode?: StageTrackPillMode;
    /** auto 模式显示时长（秒） */
    timeoutSec?: number;
    /** 自动切歌预览的数据（下一首）；isNextUp 时整卡展示它 */
    nextUp?: NowPlayingToastSong | null;
    /** 预览态：下一首内容 + 接下来播放标签 + 挂起 auto 隐藏计时 */
    isNextUp?: boolean;
    /** 描边取 accentColor，和全屏圆环同一个颜色 */
    theme?: Theme;
    /** 点卡片做什么；不给就还是个纯展示的卡片，不吃鼠标 */
    onActivate?: () => void;
    /** onActivate 的无障碍名字，说清楚点下去会发生什么 */
    activateLabel?: string;
};

const NowPlayingToast: React.FC<NowPlayingToastProps> = ({
    song,
    trackKey,
    isDaylight,
    mode = 'auto',
    timeoutSec = 10,
    nextUp = null,
    isNextUp = false,
    theme,
    onActivate,
    activateLabel,
}) => {
    const { t } = useTranslation();

    // 预览态内容收口：isNextUp 且给了 nextUp 时整卡展示下一首，否则常规
    const shown = isNextUp && nextUp ? nextUp : song;
    const label = isNextUp ? t('ui.stageTrackPillNext') : t('ui.stageTrackPillNow');

    // The last cover URL that failed to load, so a dead one falls back to the placeholder instead
    // of a blank square. Only the latest is remembered: a URL that comes back later gets a fresh
    // attempt, which is what a transient network failure deserves.
    const [brokenCoverUrl, setBrokenCoverUrl] = useState<string | null>(null);
    const coverSrc = shown.coverUrl && shown.coverUrl !== brokenCoverUrl ? shown.coverUrl : null;

    const bottomBarBottomPx = usePlayerBottomBarBottomPx();

    // 可见性状态机：never 不渲染；always 常驻；auto 换歌重新计时。
    // isNextUp（预览下一首）挂起计时，翻回 false 后（即使 trackKey 没变）重新计时。
    const [visible, setVisible] = useState(mode !== 'never');
    const isPositioning = useNowPlayingCardLayoutStore(state => state.isPositioning);
    const holdOpen = isPositioning || mode === 'always' || isNextUp;
    const hideDelayMs = Math.max(3, Math.min(60, Math.round(timeoutSec))) * 1000;
    useEffect(() => {
        if (mode === 'never' && !isPositioning) {
            setVisible(false);
            return;
        }
        setVisible(true);
        if (holdOpen) return;
        // 上一轮的 cleanup 一定在本轮之前跑完，所以不需要额外记 timeout id
        const timer = window.setTimeout(() => setVisible(false), hideDelayMs);
        return () => window.clearTimeout(timer);
    }, [mode, hideDelayMs, trackKey, holdOpen, isPositioning]);

    const frameRef = useRef<HTMLDivElement | null>(null);
    const { ref: layoutRef, invalidate: invalidateLayout } = usePlayerOverlayObstacle('now-playing-card', 'now-playing');
    const setFrameRef = React.useCallback((element: HTMLDivElement | null) => {
        frameRef.current = element;
        layoutRef(element);
    }, [layoutRef]);
    const [cardSize, setCardSize] = useState({ width: 0, height: 0 });
    useEffect(() => {
        const frame = frameRef.current;
        if (!frame || typeof ResizeObserver === 'undefined') return;
        const observer = new ResizeObserver(([entry]) => {
            // contentRect 而不是 getBoundingClientRect：外层这一圈在做 x 位移动画，
            // 后者会把 transform 算进去。
            const { width, height } = entry.contentRect;
            setCardSize(prev => (
                Math.abs(prev.width - width) < 0.5 && Math.abs(prev.height - height) < 0.5
                    ? prev
                    : { width, height }
            ));
        });
        observer.observe(frame);
        return () => observer.disconnect();
    }, [visible]);

    const position = useNowPlayingCardPosition(frameRef, cardSize, bottomBarBottomPx, visible, invalidateLayout);

    return (
        <>
        <AnimatePresence>
            {visible && (
                <motion.div
                    ref={setFrameRef}
                    onUpdate={invalidateLayout}
                    initial={{ opacity: 0, x: isPositioning ? 0 : -32 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -16 }}
                    transition={{ duration: 0.35, ease: 'easeOut' }}
                    // 底边跟右下角面板开关按钮和中间的进度条胶囊落在同一条基线上，
                    // 由共享 MotionValue 直接驱动 bottom（默认 32，即原来的 bottom-8）。
                    style={position.style}
                    data-now-playing-card=""
                    className={`pointer-events-none fixed w-max max-w-[calc(100vw-48px)] ${isPositioning ? 'z-[65]' : 'z-40'}`}
                >
                    {/* Toast 卡片（playing-toast 样式）。

                        没有 key，所以卡片在场期间不会因为换内容重挂：正在播放 → 预告下一首 →
                        那首真的播起来，是一条连续的事，中间不该滑出再滑进来。内容就地换掉，宽度
                        由 layout="size" 补间过去——短的正在播放跳到长的接下来播放，看到的是卡片
                        自己变长。进场动画留给「卡片出现」那一次（外层 AnimatePresence 管挂载）。

                        layout="size" 只管尺寸，位移和按下反馈留给 initial/whileTap，不进 layout。

                        给了 onActivate 就渲染成真的 button：键盘和焦点环白送，而且外层那层
                        pointer-events-none 只在这一个元素上翻回来——描边和扫光都还是不吃鼠标的。 */}
                    <motion.button
                        onUpdate={invalidateLayout}
                        onLayoutAnimationComplete={invalidateLayout}
                        data-toast-card=""
                        type="button"
                        layout="size"
                        onClick={isPositioning ? event => event.preventDefault() : onActivate}
                        {...(isPositioning ? position.handlers : {})}
                        disabled={!onActivate && !isPositioning}
                        aria-label={isPositioning ? t('options.stageTrackPillReposition') : onActivate ? activateLabel : undefined}
                        style={isPositioning ? { touchAction: 'none', outline: '2px solid currentColor', outlineOffset: 3 } : undefined}
                        initial={{ opacity: 0, x: isPositioning ? 0 : -24 }}
                        animate={{ opacity: 1, x: 0 }}
                        whileTap={onActivate && !isPositioning ? { opacity: 0.85 } : undefined}
                        transition={{ duration: 0.35, ease: 'easeOut' }}
                        className={`relative flex min-w-[min(240px,calc(100vw-48px))] max-w-[calc(100vw-48px)] items-center gap-3 overflow-hidden rounded-2xl border p-2 pr-4 text-left backdrop-blur-xl shadow-lg transition-colors ${
                            isDaylight ? 'border-black/10 bg-white/35 text-zinc-900' : 'border-white/10 bg-black/35 text-white'
                        } ${isPositioning ? 'pointer-events-auto cursor-grab select-none active:cursor-grabbing' : onActivate
                            ? `pointer-events-auto cursor-pointer ${isDaylight ? 'hover:bg-white/55' : 'hover:bg-black/55'}`
                            : ''}`}
                    >
                        {/* 顶部光线（进场的横向扫光）。混音期间收掉：描边现在正压在卡片边框上，
                            再叠一条亮线就是同一条边上两层东西，读起来是好几层边框套在一起。 */}
                        <motion.span
                            aria-hidden
                            data-toast-sheen=""
                            initial={{ scaleX: 0 }}
                            animate={{ scaleX: 1, opacity: 1 }}
                            transition={{ duration: 0.5, ease: 'easeOut' }}
                            className={`absolute inset-x-0 top-0 h-[2px] origin-left ${
                                isDaylight
                                    ? 'bg-gradient-to-r from-transparent via-black/40 to-transparent'
                                    : 'bg-gradient-to-r from-transparent via-white/50 to-transparent'
                            }`}
                        />
                        {/* 封面和文字块也带 layout：卡片的尺寸补间是靠 transform 做的，途中
                            没有自己 layout 的子节点会被一起拉扁。带上它俩，framer 会逐层把缩放
                            反解掉，封面不变形、歌名不横向压扁。 */}
                        <motion.div
                            layout
                            // Which of the two the frame settled on, so a test can tell "showed the
                            // cover" from "fell back" - the difference used to be invisible from
                            // the outside, which is how the blank square went unnoticed.
                            data-toast-cover={coverSrc ? 'image' : 'placeholder'}
                            className={`relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg ${
                                isDaylight ? 'bg-zinc-200' : 'bg-zinc-800'
                            }`}
                        >
                            {/* An <img> rather than a background-image, for the two things a
                                background cannot do: it reports failure, and the browser parses the
                                URL instead of the CSS tokenizer (an unquoted url() is voided
                                outright by a space, a bracket or the comma in a multi-value cover
                                field, and voided silently). Failure matters because a cover URL
                                here can be a revoked blob - the media cache mints object URLs and
                                takes them back on the next track - and a dead URL used to leave a
                                bare grey square, since the placeholder below only stood in when
                                there was no URL at all. */}
                            {coverSrc && (
                                <img
                                    key={coverSrc}
                                    src={coverSrc}
                                    alt=""
                                    aria-hidden
                                    decoding="async"
                                    draggable={false}
                                    onError={() => setBrokenCoverUrl(coverSrc)}
                                    className="absolute inset-0 h-full w-full object-cover"
                                />
                            )}
                            {!coverSrc && <Music size={18} className={isDaylight ? 'text-black/35' : 'text-white/35'} />}
                        </motion.div>
                        <motion.div layout className="min-w-0 max-w-[200px] flex-1">
                            {/* 正在播放 / 接下来播放：歌名上方。切歌那一刻整张卡片不重挂，所以这
                                一行是自己淡入淡出换掉的，不跟着进场动画走。
                                高度写死成和 leading 一样的 10px：mode="wait" 换字的中途这一行是
                                空的，不占住高度的话歌名会往上跳一下再落回来。 */}
                            <div
                                className={`h-[10px] text-[9px] font-semibold uppercase leading-[10px] tracking-[0.14em] select-none ${
                                    isDaylight ? 'text-black/45' : 'text-white/45'
                                }`}
                            >
                                <AnimatePresence mode="wait" initial={false}>
                                    <motion.span
                                        key={label}
                                        className="block"
                                        initial={{ opacity: 0 }}
                                        animate={{ opacity: 1 }}
                                        exit={{ opacity: 0 }}
                                        transition={{ duration: 0.18, ease: 'easeOut' }}
                                    >
                                        {label}
                                    </motion.span>
                                </AnimatePresence>
                            </div>
                            <div className="truncate text-[13px] font-bold leading-4">{shown.title}</div>
                            <div
                                className={`truncate text-[11px] font-medium leading-[14px] ${
                                    isDaylight ? 'text-black/55' : 'text-white/50'
                                }`}
                            >
                                {shown.artist || t('ui.unknownArtist')}
                            </div>
                        </motion.div>
                    </motion.button>
                </motion.div>
            )}
        </AnimatePresence>
        {isPositioning && <NowPlayingCardPositioner isDaylight={isDaylight} onSave={position.save} onCancel={position.cancel} onReset={position.reset} />}
        </>
    );
};

export default NowPlayingToast;
