import { VISUALIZER_REGISTRY } from '../components/visualizer/registry';
import { useCarSettingsStore } from '../stores/useCarSettingsStore';
import { useVisualizerSettingsStore } from '../stores/useVisualizerSettingsStore';

// 车机性能建议只组合已有的本地设置，不另存档位，用户仍可逐项调整。
export const CAR_PERFORMANCE_PRESETS = [
    { value: 'smooth', label: 'car.perfSmooth', pool: 'car.perfLight', frameRate: 24, covers: 1, scale: 0.5 },
    { value: 'balanced', label: 'car.perfBalanced', pool: 'car.perfMixed', frameRate: 30, covers: 2, scale: 0.75 },
    { value: 'quality', label: 'car.perfQuality', pool: 'car.perfAll', frameRate: 60, covers: 4, scale: 1 },
] as const;

export type CarPerformancePreset = typeof CAR_PERFORMANCE_PRESETS[number];
export type CarPerformanceReport = { fps: number; p95Ms: number; recommended: CarPerformancePreset };
export const CAR_PERFORMANCE_SAMPLE_MS = 3000;

/** 采用实际完成绘制的间隔。每档要求平均帧率达到目标的九成，且 95% 的帧在 1.5 个目标帧周期内完成。 */
export const evaluateCarPerformance = (intervals: readonly number[]): CarPerformanceReport | null => {
    if (intervals.length < 12 || intervals.some(ms => !Number.isFinite(ms) || ms <= 0)) return null;
    const duration = intervals.reduce((sum, ms) => sum + ms, 0);
    if (duration < CAR_PERFORMANCE_SAMPLE_MS) return null;
    const fps = intervals.length * 1000 / duration;
    const p95Ms = [...intervals].sort((a, b) => a - b)[Math.ceil(intervals.length * 0.95) - 1];
    const [smooth, balanced, quality] = CAR_PERFORMANCE_PRESETS;
    const meetsTarget = (rate: number) => fps >= rate * 0.9 && p95Ms <= 1500 / rate;
    const recommended = meetsTarget(quality.frameRate) ? quality : meetsTarget(balanced.frameRate) ? balanced : smooth;
    return { fps, p95Ms, recommended };
};

/** 仅在用户点击应用后写入；保留当前样式、随机开关，以及与渲染倍率无关的参数。 */
export const applyCarPerformancePreset = (preset: CarPerformancePreset) => {
    const { frameRate, covers, scale, value } = preset;
    const modes = VISUALIZER_REGISTRY.filter(({ performanceTier }) => (
        value === 'quality' || performanceTier === 'light' || (value === 'balanced' && performanceTier === 'balanced')
    )).map(entry => entry.mode);
    const visualizer = useVisualizerSettingsStore.getState();
    visualizer.handleSetVisualizerFrameRate(frameRate);
    visualizer.handleSetRandomVisualizerModes(modes);
    visualizer.handleSetNebbiaTuning({ render: { ...visualizer.nebbiaTuning.render, scale } });
    visualizer.handleSetMetaphorTuning({ render: { ...visualizer.metaphorTuning.render, scale } });
    visualizer.handleSetMachiTuning({ quality: { ...visualizer.machiTuning.quality, renderScale: scale } });
    visualizer.handleSetSonnetTuning({ textureResolution: scale });
    visualizer.handleSetTemperaTuning({ textureResolution: scale });
    useCarSettingsStore.getState().setCoverLoadConcurrency(covers);
    console.info('[CarPerformance] 已应用性能档位', { preset: preset.value, frameRate, covers, scale, modeCount: modes.length });
};
