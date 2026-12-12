// @vitest-environment jsdom
import React, { act } from 'react';
import { prepareWithSegments } from '@chenglou/pretext';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Theme, VisualizerMode } from '@/types';
import type { VisualizerSharedProps } from '@/components/visualizer/definition';
import VisualizerRenderer from '@/components/visualizer/VisualizerRenderer';
import { audioBands, audioPower, lyricCurrentTime } from '@/stores/motionSignals';

// 随机切换与 AI 主题到达时，只验证真实转场管理的实例生命周期，不加载各样式的重引擎。
const runtime = vi.hoisted(() => ({ android: true, mounts: 0, unmounts: 0 }));
vi.mock('@/android/nativeBridge', () => ({ isAndroidCar: () => runtime.android }));
vi.mock('@/android/visualizerSupport', () => ({ isAndroidVisualizerUnavailable: () => false }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/hooks/useReducedMotionFor', () => ({ useReducedMotionFor: () => false }));
vi.mock('@/components/visualizer/backgrounds/registry', () => ({ DEFAULT_VISUALIZER_BACKGROUND_MODE: 'common', getVisualizerBackgroundRegistryEntry: () => ({ song: ({ seed }: { seed: string }) => [seed] }) }));
vi.mock('@/components/visualizer/tuningRegistry', () => ({ applyVisualizerTuning: (_mode: unknown, props: unknown) => props }));
vi.mock('@/components/visualizer/VisualizerHarmonyOverlay', () => ({ default: () => null }));
vi.mock('@/components/visualizer/backgrounds/VisualizerBackgroundRenderer', async () => {
    const { createElement } = await import('react');
    return { default: ({ theme }: VisualizerSharedProps) => createElement('div', { 'data-test-background': true, 'data-test-color': theme.primaryColor }) };
});
vi.mock('@/components/visualizer/registry', async () => {
    const { createElement, useEffect } = await import('react');
    const Style = ({ mode, theme }: { mode: string; theme: Theme }) => {
        useEffect(() => { runtime.mounts++; return () => { runtime.unmounts++; }; }, []);
        return createElement('div', { 'data-test-style': mode, 'data-test-color': theme.primaryColor });
    };
    return { getVisualizerModeLabel: (mode: string) => mode, getVisualizerRegistryEntry: (mode: string) => ({ render: (props: VisualizerSharedProps) => createElement(Style, { mode, theme: props.theme }) }) };
});

let root: Root;
const originalAnimate = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'animate');
const theme = { primaryColor: '#ffffff' } as Theme;
const show = (mode: VisualizerMode, primaryColor = theme.primaryColor, seed: string = mode) => act(() => root.render(React.createElement(VisualizerRenderer, {
    lines: [], currentLineIndex: -1, currentTime: lyricCurrentTime, audioPower, audioBands,
    theme: { ...theme, primaryColor }, staticMode: false,
    mode, seed, animateStyleSwitch: true,
})));

beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    runtime.android = true; runtime.mounts = 0; runtime.unmounts = 0;
    HTMLElement.prototype.animate = vi.fn(() => ({ play: vi.fn(), pause: vi.fn(), cancel: vi.fn(), finished: new Promise(() => {}) }) as unknown as Animation);
    root = createRoot(document.body.appendChild(document.createElement('div')));
});
afterEach(() => {
    act(() => root.unmount()); document.body.replaceChildren(); vi.restoreAllMocks(); vi.unstubAllGlobals();
    if (originalAnimate) Object.defineProperty(HTMLElement.prototype, 'animate', originalAnimate);
    else Reflect.deleteProperty(HTMLElement.prototype, 'animate');
});

describe('Android 随机歌词切换的单场景绘制', () => {
    it('同曲换样式及 AI 配色沿用测量，切歌后不再保留旧歌词的字宽', () => {
        const measureText = vi.fn((text: string) => ({ width: text.length * 14 }));
        // 仅替换 pretext 使用的二维测量接口，避免把测试画布推断为最后一个 WebGPU 重载。
        const canvas: { getContext(kind: '2d'): { measureText(text: string): { width: number } } | null } = HTMLCanvasElement.prototype;
        vi.spyOn(canvas, 'getContext').mockReturnValue({ measureText });
        const measure = () => prepareWithSegments('melody', '500 42px sans-serif');
        show('classic', '#ffffff', 'song-a');
        measure();
        const calls = measureText.mock.calls.length;
        expect(calls).toBeGreaterThan(0);
        show('partita', '#ff9966', 'song-a');
        measure();
        expect(measureText).toHaveBeenCalledTimes(calls);
        show('partita', '#ff9966', 'song-b');
        measure();
        expect(measureText.mock.calls.length).toBeGreaterThan(calls);
    });

    it('连续上一首／下一首样式切换释放旧实例，AI 配色到达也不重建当前实例', () => {
        show('classic');
        for (const mode of ['partita', 'cappella', 'classic', 'partita'] as const) {
            show(mode);
            expect(document.querySelectorAll('[data-test-style]')).toHaveLength(1);
            expect(document.querySelectorAll('[data-test-background]')).toHaveLength(1);
            expect(runtime.mounts - runtime.unmounts).toBe(1);
            const current = document.querySelector('[data-test-style]');
            const background = document.querySelector('[data-test-background]');
            const mounts = runtime.mounts;
            show(mode, '#ff9966');
            expect(document.querySelector('[data-test-style]')).toBe(current);
            expect(current?.getAttribute('data-test-color')).toBe('#ff9966');
            expect(runtime.mounts).toBe(mounts);
            expect(document.querySelector('[data-test-background]')).toBe(background);
            expect(background?.getAttribute('data-test-color')).toBe('#ff9966');
        }
        expect(HTMLElement.prototype.animate).not.toHaveBeenCalled();
    });

    it('桌面端保留原有双场景转场', () => {
        runtime.android = false;
        show('classic'); show('partita');
        expect(document.querySelectorAll('[data-test-style]')).toHaveLength(2);
        expect(HTMLElement.prototype.animate).toHaveBeenCalled();
    });

    it('下一首沿用同样式时，seed 变化不创建外层歌词或背景副本', () => {
        show('classic', '#ffffff', 'song-a');
        const style = document.querySelector('[data-test-style]');
        const background = document.querySelector('[data-test-background]');
        show('classic', '#ff9966', 'song-b');
        expect(document.querySelector('[data-test-style]')).toBe(style);
        expect(document.querySelector('[data-test-background]')).toBe(background);
        expect(document.querySelectorAll('[data-visualizer-background]')).toHaveLength(1);
        expect(runtime.mounts).toBe(1);
        expect(HTMLElement.prototype.animate).not.toHaveBeenCalled();
    });
});
