import React from 'react';
import { useTranslation } from 'react-i18next';
import { Captions, MoreHorizontal, Palette, Pause, Play, Sparkles } from 'lucide-react';
import type { MotionValue } from 'framer-motion';
import { PlayerState } from '../../types';
import { useAppViewStore } from '../../stores/useAppViewStore';
import { useTypographySettingsStore } from '../../stores/useTypographySettingsStore';
import { useVisualizerSettingsStore } from '../../stores/useVisualizerSettingsStore';
import ProgressBar from '../ProgressBar';
import { CustomSelect } from '../shared/CustomSelect';
import PlayerControlSlotButton from './PlayerControlSlotButton';
import type { PlayerControlSlotContext } from './playerControlSlotActions';

interface CarPlayerControlsProps {
    /** 浏览页使用单行，播放详情保留完整操作与更大的主按钮。 */
    currentView: 'home' | 'player';
    title: string;
    artist?: string;
    compactProgress?: boolean;
    playerState: PlayerState;
    currentTime: MotionValue<number>;
    duration: number;
    /** 已换算到音频时钟的首个副歌起点（秒）。 */
    chorusTime?: number | null;
    canTogglePlay: boolean;
    controlsDisabled: boolean;
    primaryColor: string;
    secondaryColor: string;
    isDaylight: boolean;
    slotContext: PlayerControlSlotContext;
    onTogglePlay: () => void;
    onSeek: (time: number) => void;
    onNavigateToPlayer: () => void;
}

/** 车机播放栏：主要播放操作靠近左舵司机，当前页开关与既有命令共享真实能力判断。 */
const CarPlayerControls: React.FC<CarPlayerControlsProps> = ({
    currentView, title, artist, compactProgress, playerState, currentTime, duration, chorusTime, canTogglePlay,
    controlsDisabled, primaryColor, secondaryColor, isDaylight, slotContext, onTogglePlay, onSeek, onNavigateToPlayer,
}) => {
    const { t } = useTranslation();
    const isDetail = currentView === 'player';
    const subtitleHidden = useTypographySettingsStore(state => state.hidePlayerTranslationSubtitle);
    const toggleSubtitle = useTypographySettingsStore(state => state.handleToggleHidePlayerTranslationSubtitle);
    const backgroundOpacity = useVisualizerSettingsStore(state => state.backgroundOpacity);
    const backgroundMode = useVisualizerSettingsStore(state => state.visualizerBackgroundMode);
    const setBackgroundOpacity = useVisualizerSettingsStore(state => state.handleSetBackgroundOpacity);
    const setBackgroundMode = useVisualizerSettingsStore(state => state.handleSetVisualizerBackgroundMode);
    const backgroundValue = backgroundOpacity === 0 ? 'off' : backgroundMode === 'cover' ? 'cover' : 'effect';
    const actionClass = 'car-player-action flex h-12 min-w-12 shrink-0 items-center justify-center gap-2 rounded-xl px-3 text-sm font-medium disabled:opacity-35';
    const slotProps = { context: slotContext, primaryColor, isDaylight, controlsDisabled };
    // 浏览与详情只挂载一条进度，沿用低频时间写入及松手后跳转。浅色主题也要能看清未播放区。
    const progress = (
        <div data-car-player-progress="true" data-car-compact-progress={!isDetail || undefined} className="min-w-0">
            <ProgressBar currentTime={currentTime} duration={duration} chorusTime={chorusTime} onSeek={onSeek}
                primaryColor={primaryColor} secondaryColor={secondaryColor}
                trackColor={isDaylight ? 'rgba(0,0,0,.2)' : 'rgba(255,255,255,.24)'} disabled={controlsDisabled || !(duration > 0)} />
        </div>
    );
    const openMoreControls = () => {
        // 首页会自动关闭播放器面板；先走已有导航，再选控制页并展开，避免入口立即被退出保护收起。
        if (!isDetail) onNavigateToPlayer();
        const view = useAppViewStore.getState();
        view.setPanelTab('controls');
        view.setIsPanelOpen(true);
    };

    return (
        <div data-car-player-shell="true" data-car-player-layout={isDetail ? 'detail' : 'compact'} className={`w-full rounded-3xl border ${isDaylight ? 'border-black/10' : 'border-white/10'}`} style={{ color: primaryColor }}>
            <div data-car-player-heading="true" className="flex min-w-0 items-center gap-3">
                {/* 主操作放在标题之前，长歌名和宽屏都不会把切歌按钮推到乘客侧。 */}
                <div data-car-player-transport="true" className="flex shrink-0 items-center gap-2">
                    <PlayerControlSlotButton {...slotProps} actionId="prev" className="car-player-skip flex shrink-0 items-center justify-center" />
                    <button type="button" data-player-control="play-pause" aria-label={t(playerState === PlayerState.PLAYING ? 'player.pause' : 'player.play')}
                        disabled={!canTogglePlay || controlsDisabled} onClick={onTogglePlay}
                        className="car-player-play flex shrink-0 items-center justify-center disabled:opacity-35" style={{ backgroundColor: primaryColor, color: 'var(--bg-color)' }}>
                        {playerState === PlayerState.PLAYING ? <Pause size={28} fill="currentColor" /> : <Play size={28} fill="currentColor" />}
                    </button>
                    <PlayerControlSlotButton {...slotProps} actionId="next" className="car-player-skip flex shrink-0 items-center justify-center" />
                </div>
                <button type="button" data-car-player-title="true" onClick={onNavigateToPlayer} className="flex min-w-0 flex-1 items-baseline gap-3 px-2 text-left font-semibold"
                    title={artist ? `${title} · ${artist}` : title}>
                    <span className="truncate">{title}</span>
                    {artist && <span data-car-player-artist className="truncate text-sm font-normal opacity-75">{artist}</span>}
                </button>
                {!isDetail && compactProgress && progress}
                {!isDetail && <div data-car-compact-queue><PlayerControlSlotButton {...slotProps} actionId="queue" className="car-player-action flex h-12 w-12 items-center justify-center" /></div>}
                <button type="button" data-car-action="more" aria-label={t('car.moreControls')} title={t('car.moreControls')} onClick={openMoreControls} className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl"><MoreHorizontal size={22} /></button>
            </div>
            {/* 浏览时收起次要操作；点击曲名进入详情，更多仍保留原控制面板。 */}
            {isDetail && <div data-car-player-secondary="true" className="flex min-w-0 items-center gap-2">
                {progress}
                <div data-car-player-actions="true" role="group" aria-label={t('car.playerControls')} className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto overscroll-x-contain">
                    {(['like', 'loop', 'shuffle', 'queue', 'volume'] as const).map(actionId => (
                        <PlayerControlSlotButton key={actionId} {...slotProps} actionId={actionId} className="car-player-action flex h-12 min-w-12 shrink-0 items-center justify-center opacity-100" />
                    ))}
                    <button type="button" data-car-action="subtitle" className={actionClass} aria-label={t('car.subtitle')} title={t('car.subtitle')} aria-pressed={!subtitleHidden} onClick={() => toggleSubtitle(!subtitleHidden)}>
                        <Captions size={22} /><span>{t('car.subtitle')}</span>
                    </button>
                    <div className="min-w-36 shrink-0" data-car-action="background">
                        <CustomSelect value={backgroundValue} ariaLabel={t('car.background')} preferAbove isDaylight={isDaylight}
                            triggerClassName="h-12 rounded-xl px-3 text-sm border-white/10 bg-transparent" options={[
                                { value: 'off', label: t('car.backgroundOff') }, { value: 'cover', label: t('car.backgroundCover') }, { value: 'effect', label: t('car.backgroundEffect') },
                            ]} onChange={value => {
                                // 沿用现有持久化设置；关闭保持上次模式，重新启用时明确应用所选模式。
                                if (value === 'off') { setBackgroundOpacity(0); return; }
                                setBackgroundMode(value === 'cover' ? 'cover' : 'common');
                                setBackgroundOpacity(1);
                            }} />
                    </div>
                    <button type="button" data-car-action="ai-theme" className={actionClass} aria-label={t('car.aiTheme')} title={t('car.aiTheme')} disabled={!slotContext.canInvokeCommandById('theme-generate-current')}
                        onClick={() => slotContext.invokeCommandById('theme-generate-current')}><Sparkles size={22} /><span>{t('car.aiTheme')}</span></button>
                    <button type="button" data-car-action="lyric-style" className={actionClass} aria-label={t('car.lyricStyle')} title={t('car.lyricStyle')} disabled={!slotContext.canInvokeCommandById('visualizer-picker')}
                        onClick={() => slotContext.invokeCommandById('visualizer-picker')}><Palette size={22} /><span>{t('car.lyricStyle')}</span></button>
                </div>
            </div>}
        </div>
    );
};

export default CarPlayerControls;
