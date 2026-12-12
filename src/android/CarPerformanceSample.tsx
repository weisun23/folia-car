import React, { useCallback, useRef } from 'react';
import VisualizerFume from '../components/visualizer/fume/VisualizerFume';
import { getPreviewPlaceholderStartOffset } from '../components/visualizer/PreviewPlaceholder';
import { usePreviewClock } from '../components/visualizer/preview/usePreviewClock';
import { DEFAULT_THEME } from '../services/baseThemes';
import { CAR_PERFORMANCE_SAMPLE_MS, evaluateCarPerformance, type CarPerformanceReport } from './carPerformance';

// 仅在主动检测期间挂载「浮名」与内置歌词，排除初次排版和入场动画的耗时。
const SETTLE_MS = 500;

/** 由实际完成的画布帧推进示例歌词，避免设置的 30 FPS 上限或额外时钟影响测量。 */
const CarPerformanceSample: React.FC<{ onFinish: (report: CarPerformanceReport | null) => void }> = ({ onFinish }) => {
    const { currentTime, currentLineIndex, audioPower, audioBands, placeholder } = usePreviewClock({ mode: 'fume', paused: true });
    const offset = getPreviewPlaceholderStartOffset('fume', placeholder.loopDuration);
    const sample = useRef({ first: -1, start: -1, last: -1, intervals: [] as number[] });
    const onPerformanceFrame = useCallback((now: number) => {
        const run = sample.current;
        if (run.first < 0) run.first = now;
        const elapsed = now - run.first;
        currentTime.set((offset + elapsed / 1000) % placeholder.loopDuration);
        if (elapsed < SETTLE_MS || now <= run.last) return;
        if (run.start < 0) run.start = now;
        else run.intervals.push(now - run.last);
        run.last = now;
        if (now - run.start >= CAR_PERFORMANCE_SAMPLE_MS) onFinish(evaluateCarPerformance(run.intervals));
    }, [currentTime, offset, onFinish, placeholder]);

    return (
        <VisualizerFume
            currentTime={currentTime} currentLineIndex={currentLineIndex} lines={placeholder.lines}
            audioPower={audioPower} audioBands={audioBands} theme={DEFAULT_THEME} isPreviewMode
            onPerformanceFrame={onPerformanceFrame} subtitleOverlayOpacity={0}
        />
    );
};

export default CarPerformanceSample;
