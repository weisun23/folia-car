// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VisualizerSharedProps } from '../../../src/components/visualizer/definition';

// 缺少WebGL2时必须在创建GPU runtime之前判断，不能依赖异常边界捕获驱动失败。
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const state = vi.hoisted(() => ({ native: true, reduced: true, styles: vi.fn(), backgrounds: vi.fn() }));
vi.mock('../../../src/android/nativeBridge', () => ({ isAndroidCar: () => state.native }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../../../src/hooks/useReducedMotionFor', () => ({ useReducedMotionFor: () => state.reduced }));
vi.mock('../../../src/components/visualizer/registry', () => ({ getVisualizerModeLabel: (mode: string) => mode, getVisualizerRegistryEntry: (mode: string) => ({ render: () => { state.styles(mode); return React.createElement('div', { 'data-rendered': mode }); } }) }));
vi.mock('../../../src/components/visualizer/tuningRegistry', () => ({ applyVisualizerTuning: (_mode: string, props: unknown) => props }));
vi.mock('../../../src/components/visualizer/VisualizerHarmonyOverlay', () => ({ default: () => null }));
vi.mock('../../../src/components/visualizer/VisualizerBackdrop', () => ({ default: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('../../../src/components/visualizer/styleTransition/VisualizerStyleTransition', () => ({
    useStyleSwitch: (mode: string) => ({ mode, waits: false }),
    default: ({ styleSwitch, renderStyle }: { styleSwitch: { mode: string }; renderStyle: (mode: string) => React.ReactNode }) => renderStyle(styleSwitch.mode),
}));
vi.mock('../../../src/components/visualizer/backgrounds/registry', () => ({ DEFAULT_VISUALIZER_BACKGROUND_MODE: 'common', getVisualizerBackgroundRegistryEntry: (mode: string) => ({ render: () => { state.backgrounds(mode); return React.createElement('div', { 'data-background-rendered': mode }); } }) }));
const props = { theme: { backgroundColor: '#111', primaryColor: '#fff' }, lines: [], currentLineIndex: -1, isPreviewMode: true } as unknown as VisualizerSharedProps;
let root: Root | undefined;
beforeEach(() => { vi.resetModules(); state.native = true; state.reduced = true; state.styles.mockClear(); state.backgrounds.mockClear(); vi.spyOn(console, 'info').mockImplementation(() => {}); });
afterEach(() => { act(() => root?.unmount()); root = undefined; document.body.replaceChildren(); vi.restoreAllMocks(); });
const render = (element: React.ReactNode) => { const host = document.body.appendChild(document.createElement('div')); root = createRoot(host); act(() => root!.render(element)); return host; };

describe('Android GPU能力判断', () => {
    it.each(['diorama', 'hanabi', 'lumiere', 'sonnet', 'tempera'] as const)('无WebGL2时不创建%s，明确显示轻量回退状态', async mode => {
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
        const { default: Renderer } = await import('../../../src/components/visualizer/VisualizerRenderer');
        const host = render(React.createElement(Renderer, { ...props, mode }));
        expect(state.styles).not.toHaveBeenCalledWith(mode);
        expect(state.styles).toHaveBeenCalledWith('classic');
        expect(host.querySelector(`[data-car-visualizer-unavailable="${mode}"]`)).not.toBeNull();
    });
    it('有WebGL2时保留原样式并释放探针上下文', async () => {
        const loseContext = vi.fn();
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ isContextLost: () => false, getExtension: () => ({ loseContext }) } as never);
        const { default: Renderer } = await import('../../../src/components/visualizer/VisualizerRenderer');
        render(React.createElement(Renderer, { ...props, mode: 'diorama' }));
        expect(state.styles).toHaveBeenCalledWith('diorama');
        expect(loseContext).toHaveBeenCalledTimes(1);
    });
    it('非Native不探测或改变原来的GPU样式', async () => {
        state.native = false;
        const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext');
        const { default: Renderer } = await import('../../../src/components/visualizer/VisualizerRenderer');
        render(React.createElement(Renderer, { ...props, mode: 'diorama' }));
        expect(context).not.toHaveBeenCalled();
        expect(state.styles).toHaveBeenCalledWith('diorama');
    });
    it.each(['latent', 'nomand'] as const)('无WebGL2时不创建%s背景并显示静态回退', async mode => {
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
        const { default: Background } = await import('../../../src/components/visualizer/backgrounds/VisualizerBackgroundRenderer');
        const host = render(React.createElement(Background, { ...props, config: { mode } } as never));
        expect(state.backgrounds).not.toHaveBeenCalledWith(mode);
        expect(host.querySelector(`[data-car-background-unavailable="${mode}"]`)).not.toBeNull();
    });
    it('DOM样式不因GPU不可用而被禁用，也不创建额外探针', async () => {
        const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext');
        const { default: Renderer } = await import('../../../src/components/visualizer/VisualizerRenderer');
        render(React.createElement(Renderer, { ...props, mode: 'cadenza' }));
        expect(context).not.toHaveBeenCalled();
        expect(state.styles).toHaveBeenCalledWith('cadenza');
    });
    it('能力回退结束后不会把页面一直标记成正在切换样式', async () => {
        state.reduced = false;
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
        const { default: Renderer } = await import('../../../src/components/visualizer/VisualizerRenderer');
        const { whenFree } = await import('../../../src/components/visualizer/preview/pictureTurns');
        render(React.createElement(Renderer, { ...props, mode: 'diorama', animateStyleSwitch: true }));
        const ready = vi.fn();
        whenFree(ready);
        expect(ready).toHaveBeenCalledTimes(1);
    });
});
