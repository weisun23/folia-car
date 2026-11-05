// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { motionValue, type MotionProps } from 'framer-motion';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_THEME } from '../../../src/services/baseThemes';

// 挂载真实 Fume 画布外层，受控生成 Motion transform，复现旧核 CSS 居中位移被覆盖。
const capability = vi.hoisted(() => ({ android: true, generated: 'none' }));
vi.mock('../../../src/android/nativeBridge', () => ({ isAndroidCar: () => capability.android }));
vi.mock('../../../src/components/visualizer/VisualizerShell', () => ({ default: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('../../../src/components/visualizer/VisualizerSubtitleOverlay', () => ({ default: () => null }));
vi.mock('../../../src/components/visualizer/fume/useFumeCanvasStage', () => ({ useFumeCanvasStage: () => undefined }));
vi.mock('framer-motion', async importOriginal => {
    const actual = await importOriginal<typeof import('framer-motion')>();
    const element = React.forwardRef<HTMLDivElement, { children?: React.ReactNode; className?: string; style?: React.CSSProperties; transformTemplate?: MotionProps['transformTemplate'] }>(
        ({ children, className, style, transformTemplate }, ref) => React.createElement('div', {
            ref, className, style: { ...style, transform: transformTemplate?.({}, capability.generated) ?? capability.generated },
        }, children),
    );
    return { ...actual, motion: { div: element } };
});
import VisualizerFume from '../../../src/components/visualizer/fume/VisualizerFume';

let root: Root | undefined;
beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal('ResizeObserver', class implements ResizeObserver {
        constructor(private callback: ResizeObserverCallback) {}
        observe(target: Element) {
            const size = [{ inlineSize: 1192, blockSize: 720 }];
            this.callback([{ target, contentRect: new DOMRectReadOnly(0, 0, 1192, 720), borderBoxSize: size, contentBoxSize: size, devicePixelContentBoxSize: size }], this);
        }
        unobserve() {}
        disconnect() {}
    });
});
afterEach(async () => {
    await act(async () => root?.unmount());
    root = undefined;
    document.body.textContent = '';
    vi.unstubAllGlobals();
});

describe('Fume 画布旧核居中', () => {
    it.each([
        [true, false, 'none', 'translateX(-50%)'],
        [true, false, 'scale(0.985)', 'translateX(-50%) scale(0.985)'],
        [true, true, 'none', 'none'],
        [true, true, 'scale(0.985)', 'scale(0.985)'],
        [false, false, 'scale(0.985)', 'scale(0.985)'],
    ] as const)('Android=%s、独立translate=%s、Motion=%s 时保留正确变换', async (android, translate, generated, expected) => {
        capability.android = android;
        capability.generated = generated;
        vi.stubGlobal('CSS', { supports: () => translate });
        const host = document.body.appendChild(document.createElement('div'));
        root = createRoot(host);
        await act(async () => root!.render(React.createElement(VisualizerFume, {
            currentTime: motionValue(3), currentLineIndex: -1, lines: [], theme: DEFAULT_THEME, paused: true,
            audioPower: motionValue(0), audioBands: { bass: motionValue(0), lowMid: motionValue(0), mid: motionValue(0), vocal: motionValue(0), treble: motionValue(0) },
        })));
        const wrapper = host.querySelector('canvas')!.parentElement!;
        expect(wrapper.classList.contains('left-1/2')).toBe(true);
        expect(wrapper.style.width).toBe('1192px');
        expect(wrapper.style.transform).toBe(expected);
    });
});
