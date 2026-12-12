// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CarPerformanceCheck from '@/android/CarPerformanceCheck';
import { evaluateCarPerformance } from '@/android/carPerformance';
import { getVisualizerRegistryEntry } from '@/components/visualizer/registry';
import { useCarSettingsStore } from '@/stores/useCarSettingsStore';
import { useVisualizerSettingsStore } from '@/stores/useVisualizerSettingsStore';
import { readStoredVisualizerFrameRate } from '@/stores/visualizerSettingsPersistence';
import { BUILTIN_VISUALIZER_MODES } from '@/types/visualizerModes';
import { restoreGlobalVisualizerFrameRateLimiter } from '@/utils/frameRateLimiter';

// 用完成绘制的时间驱动真实检测流程，未启动时不应挂载歌词画布或改变任何档位。
const renderer = vi.hoisted(() => ({ frame: null as ((timeMs: number) => void) | null }));
vi.mock('@/components/visualizer/fume/VisualizerFume', () => ({
    default: ({ onPerformanceFrame }: { onPerformanceFrame: (timeMs: number) => void }) => {
        React.useEffect(() => {
            renderer.frame = onPerformanceFrame;
            return () => { renderer.frame = null; };
        }, [onPerformanceFrame]);
        return React.createElement('canvas');
    },
}));
vi.mock('react-i18next', async original => ({ ...await original<object>(), useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/android/nativeBridge', () => ({ isAndroidCar: () => true }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
afterEach(() => {
    act(() => root?.unmount());
    root = undefined;
    vi.restoreAllMocks();
    restoreGlobalVisualizerFrameRateLimiter();
    useCarSettingsStore.setState(useCarSettingsStore.getInitialState());
    useVisualizerSettingsStore.setState(useVisualizerSettingsStore.getInitialState());
    document.body.replaceChildren();
    localStorage.clear();
});

const mount = async () => {
    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    const option = { id: 'carPerformance', labelKey: 'car.perfTitle', group: { id: 'carSettings', titleKey: 'car.settings' } };
    await act(async () => root!.render(React.createElement(CarPerformanceCheck, { option })));
    return async (label: string) => {
        const button = [...host.querySelectorAll('button')].find(element => element.textContent === label);
        expect(button?.disabled).toBe(false);
        await act(async () => {
            button!.click();
            if (label === 'car.perfStart') await import('@/android/CarPerformanceSample');
        });
    };
};

describe('车机歌词性能检测', () => {
    it('依据实测平均帧率和慢帧选择档位，渲染不足时不给出建议', () => {
        expect(evaluateCarPerformance(Array(180).fill(17))?.recommended.value).toBe('quality');
        expect(evaluateCarPerformance(Array(90).fill(34))?.recommended.value).toBe('balanced');
        expect(evaluateCarPerformance(Array(60).fill(50))?.recommended.value).toBe('smooth');
        const stutters = evaluateCarPerformance([...Array(175).fill(16), ...Array(12).fill(36)]);
        expect(stutters?.fps).toBeGreaterThan(54);
        expect(stutters?.p95Ms).toBe(36);
        expect(stutters?.recommended.value).toBe('balanced');
        expect(evaluateCarPerformance([])).toBeNull();
        expect(evaluateCarPerformance(Array(4).fill(800))).toBeNull();
        expect(evaluateCarPerformance(Array(80).fill(25))).toBeNull();
        expect(evaluateCarPerformance([...Array(200).fill(17), NaN])).toBeNull();
    });

    it('首帧后排除入场时间，建议只预选，手动覆盖并点击应用才保存', async () => {
        const click = await mount();
        expect(renderer.frame).toBeNull();
        await click('car.perfStart');
        expect(renderer.frame).toBeTypeOf('function');
        act(() => { for (let now = 500; now < 4000; now += 20) renderer.frame!(now); });
        expect(document.querySelector('canvas')).toBeTruthy();
        act(() => renderer.frame!(4000));
        expect(renderer.frame).toBeNull();
        expect(document.querySelector('[aria-pressed="true"]')?.textContent).toBe('car.perfBalanced');
        expect(localStorage.getItem('visualizer_frame_rate')).toBeNull();
        await click('car.perfSmooth');
        expect(localStorage.getItem('visualizer_frame_rate')).toBeNull();
        await click('car.perfApply');
        expect(readStoredVisualizerFrameRate()).toBe(24);
    });

    it('取消与页面隐藏都会释放画布，后台帧不产生建议或写入', async () => {
        const click = await mount();
        await click('car.perfStart');
        await click('ui.cancel');
        expect(renderer.frame).toBeNull();
        await click('car.perfStart');
        vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
        act(() => { document.dispatchEvent(new Event('visibilitychange')); });
        expect(renderer.frame).toBeNull();
        expect(document.querySelector('[role="alert"]')?.textContent).toBe('car.perfIncomplete');
        expect(document.querySelector('[aria-pressed="true"]')).toBeNull();
        expect(localStorage.getItem('visualizer_frame_rate')).toBeNull();
    });

    it.each([
        ['car.perfSmooth', 24, 1, 0.5, ['light']],
        ['car.perfBalanced', 30, 2, 0.75, ['light', 'balanced']],
        ['car.perfQuality', 60, 4, 1, ['light', 'balanced', 'heavy']],
    ] as const)('可直接应用 %s，保留当前样式、随机开关和其他调参', async (label, fps, covers, scale, tiers) => {
        useVisualizerSettingsStore.setState({ visualizerMode: 'metaphor', randomVisualizerModePerSong: true });
        const previous = useVisualizerSettingsStore.getState();
        const click = await mount();
        await click(label);
        await click('car.perfApply');
        const current = useVisualizerSettingsStore.getState();
        expect(current.visualizerMode).toBe('metaphor');
        expect(current.randomVisualizerModePerSong).toBe(true);
        const expected = BUILTIN_VISUALIZER_MODES.filter(mode => tiers.some(tier => tier === getVisualizerRegistryEntry(mode).performanceTier));
        expect(current.randomVisualizerModes).toEqual(expected);
        expect(readStoredVisualizerFrameRate()).toBe(fps);
        expect(useCarSettingsStore.getState().coverLoadConcurrency).toBe(covers);
        expect(current.machiTuning.quality).toEqual({ ...previous.machiTuning.quality, renderScale: scale });
        expect(current.nebbiaTuning.render).toEqual({ ...previous.nebbiaTuning.render, scale });
        expect(current.metaphorTuning.render).toEqual({ ...previous.metaphorTuning.render, scale });
        expect(current.sonnetTuning.textureResolution).toBe(scale);
        expect(current.temperaTuning.textureResolution).toBe(scale);
    });
});
