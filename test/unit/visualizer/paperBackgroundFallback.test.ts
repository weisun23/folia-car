// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { motionValue } from 'framer-motion';
import type { AudioBands, Theme } from '@/types';
import { FirstFrameContext } from '@/components/visualizer/styleTransition/firstFrame';

// 验证不支持 WebGL2 时不构造 Paper 背景，静态主题与首帧完成信号仍然可用。
const paper = vi.hoisted(() => ({ render: vi.fn() }));
const colors = vi.hoisted(() => ({ extract: vi.fn(async () => ['#ffffff']) }));
vi.mock('@paper-design/shaders-react', () => {
    const shader = () => { paper.render(); return React.createElement('canvas', { 'data-paper-shader': '' }); };
    return { Dithering: shader, MeshGradient: shader, FlutedGlass: shader, HalftoneDots: shader, ImageDithering: shader, LensDistortion: shader, PaperTexture: shader };
});
vi.mock('@/utils/colorExtractor', () => ({ extractRepresentativeColors: colors.extract }));
vi.mock('@/stores/motionSignals', () => ({ beatImpact: { get: () => 0 }, downbeatImpact: { get: () => 0 } }));
vi.mock('@/services/beatFx/beatFxLive', () => ({ getBeatEffectStrength: () => 0, isBeatFxReady: () => false }));
import LatentBackground from '@/components/visualizer/backgrounds/latent/LatentBackground';
import NomandBackgroundLayer from '@/components/visualizer/backgrounds/nomand/NomandBackgroundLayer';

let root: Root;
let host: HTMLDivElement;
let supported = false;
const lost = vi.fn();
const frame = vi.fn(() => 1);
const theme = { backgroundColor: '#123456', primaryColor: '#abcdef', secondaryColor: '#654321', accentColor: '#fedcba' } as Theme;
const report = { claim: vi.fn(), drawn: vi.fn() };
const background = (kind: 'latent' | 'nomand', nextTheme = theme) => kind === 'latent'
    ? React.createElement(LatentBackground, { theme: nextTheme, coverUrl: 'cover.jpg', audioPower: motionValue(0), audioBands: {} as AudioBands, staticMode: false, paused: false, blendMs: 500, blendProgress: motionValue(0) })
    : React.createElement(NomandBackgroundLayer, { theme: nextTheme, coverUrl: 'cover.jpg' });
const show = async (kind: 'latent' | 'nomand', nextTheme = theme) => act(async () => {
    root.render(React.createElement(FirstFrameContext.Provider, { value: report }, background(kind, nextTheme)));
});

beforeEach(() => {
    vi.clearAllMocks(); supported = false;
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) => {
        if (kind === 'webgl2' && supported) return { isContextLost: () => false, getExtension: () => ({ loseContext: lost }) };
        return null;
    }) as typeof HTMLCanvasElement.prototype.getContext);
    vi.stubGlobal('requestAnimationFrame', frame); vi.stubGlobal('cancelAnimationFrame', vi.fn());
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(() => {
    act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals();
    delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT;
});

describe.each(['latent', 'nomand'] as const)('%s 无 WebGL2 退回静态主题', kind => {
    it('不创建 shader、不订阅动画，保留主题背景且立即报告首帧', async () => {
        await show(kind);
        expect(paper.render).not.toHaveBeenCalled();
        expect(host.querySelector('canvas')).toBeNull();
        expect((host.firstElementChild as HTMLElement).style.backgroundColor).toBe('rgb(18, 52, 86)');
        expect(frame).not.toHaveBeenCalled();
        expect(colors.extract).not.toHaveBeenCalled();
        expect(report.drawn).toHaveBeenCalled();
        await show(kind, { ...theme, backgroundColor: '#654321' });
        expect((host.firstElementChild as HTMLElement).style.backgroundColor).toBe('rgb(101, 67, 33)');
        expect(frame).not.toHaveBeenCalled();
    });
    it('支持 WebGL2 时仍使用原 Paper 背景并释放能力探针', async () => {
        supported = true;
        await show(kind);
        expect(paper.render).toHaveBeenCalled();
        expect(host.querySelector('canvas')).not.toBeNull();
        expect(lost).toHaveBeenCalledTimes(1);
    });
});
