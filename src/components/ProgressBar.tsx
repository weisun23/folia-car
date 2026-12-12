import React, { useCallback, useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { MotionValue, useMotionValueEvent } from 'framer-motion';
import { getProgressFillStep, getProgressFillStepFraction } from './progressFillStep';

// 普通播放进度：高频时间写入DOM，拖动结束后提交跳转。

interface ProgressBarProps {
    currentTime: MotionValue<number>;
    duration: number;
    /** 来源已标注的副歌起点，单位为音频播放秒。 */
    chorusTime?: number | null;
    onSeek: (time: number) => void;
    onSeekStart?: () => void;
    onSeekEnd?: () => void;
    primaryColor?: string;
    secondaryColor?: string;
    trackColor?: string;
    disabled?: boolean;
    edgeStyle?: 'rounded' | 'square';
}


const formatTime = (time: number) => {
    if (isNaN(time)) return "00:00";
    const minutes = Math.floor(time / 60);
    const seconds = Math.floor(time % 60);
    return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
};

const ProgressBar: React.FC<ProgressBarProps> = ({
    currentTime,
    duration,
    chorusTime = null,
    onSeek,
    onSeekStart,
    onSeekEnd,
    primaryColor = 'white',
    secondaryColor = 'rgba(255,255,255,0.5)',
    trackColor = 'rgba(255,255,255,0.1)',
    disabled = false,
    edgeStyle = 'rounded',
}) => {
    const { t } = useTranslation();
    const progressRef = useRef<HTMLDivElement>(null);
    const timeRef = useRef<HTMLSpanElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const isDraggingRef = useRef(false);
    const lastDisplayedSecondRef = useRef<number | null>(null);
    const lastInputSecondRef = useRef<number | null>(null);
    const trackDeviceWidthRef = useRef(0);
    const lastFillStepRef = useRef<number | null>(null);
    const chorusFraction = chorusTime !== null && duration > 0 ? chorusTime / duration : 0;

    // Keeps continuous progress on the compositor while coarse values update only when needed.
    const updateUI = useCallback((value: number, force = false, syncInput = true, bypassDrag = false) => {
        if (!bypassDrag && isDraggingRef.current) return;

        const safeValue = Number.isFinite(value) ? Math.max(0, value) : 0;
        const clampedValue = duration > 0 ? Math.min(safeValue, duration) : safeValue;
        const displayedSecond = Math.floor(clampedValue);

        // Nothing is painted without a duration, and that is the fix for the flash at the start of
        // a blend: the app switches to the incoming track the moment the overlap begins, but its
        // duration arrives a beat later - automix logs the same gap as `no duration for this track
        // yet`. Treating unknown as zero drew one frame of empty bar and then snapped back, which
        // reads as the bar being re-created. Holding the last fill for those few frames is the only
        // honest option: the fraction is genuinely unknown until the denominator exists.
        // The capsule sits on a backdrop blur, so every clip-path write repaints it. A 4-minute song
        // moves the edge about two device pixels a second, so the fill is written only when its edge
        // reaches the next quarter device pixel instead of on every frame.
        const deviceWidth = trackDeviceWidthRef.current;
        const step = duration > 0 ? getProgressFillStep(clampedValue / duration, deviceWidth) : null;
        const fillMoved = force || step === null || step !== lastFillStepRef.current;
        if (progressRef.current && duration > 0 && fillMoved) {
            lastFillStepRef.current = step;
            const progress = step === null
                ? Math.min(1, clampedValue / duration)
                : getProgressFillStepFraction(step, deviceWidth);
            const hiddenPercent = ((1 - progress) * 100).toFixed(4);
            progressRef.current.style.clipPath = edgeStyle === 'square'
                ? `inset(0 ${hiddenPercent}% 0 0)`
                : `inset(0 ${hiddenPercent}% 0 0 round 999px)`;
        }

        if (timeRef.current && (force || lastDisplayedSecondRef.current !== displayedSecond)) {
            timeRef.current.textContent = formatTime(clampedValue);
            lastDisplayedSecondRef.current = displayedSecond;
        }

        if (syncInput && inputRef.current && (force || lastInputSecondRef.current !== displayedSecond)) {
            inputRef.current.value = clampedValue.toString();
            lastInputSecondRef.current = displayedSecond;
        }
    }, [duration, edgeStyle]);

    useLayoutEffect(() => {
        updateUI(currentTime.get(), true);
    }, [currentTime, updateUI]);

    useMotionValueEvent(currentTime, "change", (latest: number) => {
        updateUI(latest);
    });

    // Tracks the fill's width in device pixels for the quarter-pixel steps; a resize repaints once.
    useLayoutEffect(() => {
        const fill = progressRef.current;
        if (!fill || typeof ResizeObserver === 'undefined') return;
        // device-pixel-content-box also fires when the window moves to a screen with another scale.
        const observer = new ResizeObserver(([entry]) => {
            const deviceWidth = entry?.devicePixelContentBoxSize?.[0]?.inlineSize
                ?? fill.getBoundingClientRect().width * (window.devicePixelRatio || 1);
            if (deviceWidth === trackDeviceWidthRef.current) return;
            trackDeviceWidthRef.current = deviceWidth;
            updateUI(currentTime.get(), true);
        });
        try {
            observer.observe(fill, { box: 'device-pixel-content-box' });
        } catch {
            observer.observe(fill);
        }
        return () => observer.disconnect();
    }, [currentTime, updateUI]);

    const handleInput = (e: React.FormEvent<HTMLInputElement>) => {
        if (disabled) {
            return;
        }
        const val = Number(e.currentTarget.value);
        updateUI(val, false, false, true);
        // iOS Safari bug: 点击的时候触发 pointerup 事件会早于 input 事件，导致点击失效
        // chromium：pointerdown → input → pointerup
        // iOS Safari：pointerdown → pointerup → input （why?）
        // 这里补偿一次 onSeek 进行适配
        if (!isDraggingRef.current) {
            onSeek(val);
        }
    };

    const handleSeekStart = (e: React.PointerEvent<HTMLInputElement>) => {
        if (disabled) return;
        isDraggingRef.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        onSeekStart?.();
    };

    const handleSeekEnd = (e: React.PointerEvent<HTMLInputElement>) => {
        if (disabled) return;
        const value = Number(e.currentTarget.value);
        isDraggingRef.current = false;
        updateUI(value, true);
        onSeek(value);
        onSeekEnd?.();
    };

    const handleSeekCancel = () => {
        isDraggingRef.current = false;
        updateUI(currentTime.get(), true);
        onSeekEnd?.();
    };


    return (
        <div
            className="flex items-center gap-3 w-full select-none"
            style={{
                '--progress-fill': primaryColor,
                '--progress-track': trackColor,
                '--progress-text': secondaryColor,
            } as React.CSSProperties}
        >

            <span
                ref={timeRef}
                className="text-[10px] font-mono font-medium opacity-60 w-8 text-right text-[var(--progress-text)]"
            >
                00:00
            </span>

            <div
                className={`relative h-1.5 flex-1 flex items-center group bg-[var(--progress-track)] ${edgeStyle === 'rounded' ? 'rounded-sm md:rounded-full' : ''} ${disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
            >
                <div
                    ref={progressRef}
                    className={`absolute top-0 left-0 h-full pointer-events-none bg-[var(--progress-fill)] ${edgeStyle === 'rounded' ? 'rounded-sm md:rounded-full' : ''}`}
                    style={{
                        width: '100%',
                        clipPath: edgeStyle === 'square'
                            ? 'inset(0 100% 0 0)'
                            : 'inset(0 100% 0 0 round 999px)',
                        willChange: 'clip-path',
                    }}
                />
                {/* 两端各留 1%，刻度略高于轨道且不接收触摸，进度滑块继续独占整块命中区。 */}
                {chorusFraction > 0.01 && chorusFraction < 0.99 && (
                    <div data-chorus-marker="" aria-hidden="true"
                        className="pointer-events-none absolute top-1/2 h-3.5 w-0.5 rounded-full bg-[var(--progress-fill)] opacity-75"
                        style={{ left: `${(chorusFraction * 100).toFixed(3)}%`, transform: 'translate(-50%, -50%)' }} />
                )}
                <input
                    ref={inputRef}
                    type="range"
                    aria-label={t('ui.progress')}
                    min={0} max={duration || 100}
                    step={0.1}
                    disabled={disabled}
                    defaultValue={0}
                    onPointerDown={handleSeekStart}
                    onPointerUp={handleSeekEnd}
                    onPointerCancel={handleSeekCancel}
                    onInput={handleInput}
                    onChange={() => { }} // React requires this
                    onClick={(e) => e.stopPropagation()}
                    className={`absolute inset-0 w-full h-full opacity-0 ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                />
            </div>

            <span
                className="text-[10px] font-mono font-medium opacity-60 w-8 text-[var(--progress-text)]"
            >
                {formatTime(duration)}
            </span>
        </div>
    );
};

export default ProgressBar;
