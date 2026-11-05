// @vitest-environment jsdom
import React, { act, forwardRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { motionValue } from 'framer-motion';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Container } from 'pixi.js';
import { DEFAULT_SONNET_TUNING, type Line } from '@/types';
import { DEFAULT_THEME } from '@/services/baseThemes';
import { compileSonnetProgram } from '@/components/visualizer/sonnet/sonnetProgram';
import { SonnetPixiRuntime } from '@/components/visualizer/sonnet/createSonnetPixiRuntime';
import VisualizerSonnet from '@/components/visualizer/sonnet/VisualizerSonnet';
import type { SonnetParagraph } from '@/components/visualizer/sonnet/types';

// 使用真实宿主、换程序流程和场景缓存，只替换GPU边界；画布记录最后一次真正提交的场景内容。
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const observed = vi.hoisted(() => {
    // Pixi导入阶段的混色能力探针无需真实Canvas，避免jsdom输出无关的未实现警告。
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    return { apps: [] as Array<{ canvas: HTMLCanvasElement; frames: number; running: boolean; starts: number }> };
});
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/components/visualizer/VisualizerShell', () => ({ default: forwardRef<HTMLDivElement, { children: React.ReactNode }>(({ children }, ref) => React.createElement('div', { ref }, children)) }));
vi.mock('@/components/visualizer/VisualizerSubtitleOverlay', () => ({ default: () => null }));
vi.mock('@/components/visualizer/pixi/pixiWebGLContext', () => ({ makePixiContext: async () => ({}) }));
vi.mock('@/components/visualizer/pixi/pixiProgramLinks', () => ({ linkPixiPrograms: async () => {} }));
vi.mock('@/components/visualizer/sonnet/sonnetIconTextures', () => ({ loadSonnetIconTextures: async () => ({ textures: new Map(), urls: new Set() }), releaseSonnetIconUrls: () => {} }));
vi.mock('@/components/visualizer/sonnet/sonnetFrameOverlay', () => ({ drawSonnetFrameOverlay: () => {} }));
vi.mock('@/components/visualizer/sonnet/sonnetSceneBuilder', async () => {
    const { Container } = await import('pixi.js');
    return { buildSonnetScene: (_pixi: object, _options: object, _textures: object, paragraph: SonnetParagraph) => {
        const container = new Container();
        container.label = paragraph.lines.map(line => line.line.fullText).join('');
        return { paragraph, container, shots: [], shotTimeline: [], postProcessFilters: [], transitionBlurFilter: null, transitionGlitchEffect: null, activeShotIndex: -1 };
    } };
});
vi.mock('@/components/visualizer/pixi/loadPixi', async () => {
    const pixi = await import('pixi.js');
    class Application {
        canvas = document.createElement('canvas');
        stage = new pixi.Container();
        frames = 0;
        running = false;
        starts = 0;
        ticker = { add() {}, remove() {} };
        renderer = { resize() {}, render: (stage: Container) => {
            this.frames += 1;
            this.canvas.dataset.lyrics = stage.children[0]?.children.filter(child => child.visible).map(child => child.label).join('') ?? '';
        } };
        constructor() { observed.apps.push(this); }
        async init() {}
        start() { this.running = true; this.starts += 1; }
        stop() { this.running = false; }
        destroy() { this.canvas.remove(); }
    }
    return { loadPixi: async () => ({ ...pixi, Application }) };
});

const lines: Line[] = [{ fullText: '晨光点亮安静小路', startTime: 0, endTime: 8, words: [{ text: '晨光点亮安静小路', startTime: 0, endTime: 8 }] }];
let root: Root | undefined;
let runtime: SonnetPixiRuntime | undefined;
beforeEach(() => {
    observed.apps.length = 0;
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
});
afterEach(async () => { await act(async () => root?.unmount()); root = undefined; runtime?.destroy(); runtime = undefined; document.body.textContent = ''; vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('Sonnet 暂停时歌词可见性', () => {
    it('同曲隐藏和恢复程序后各提交一帧，不启动持续ticker', async () => {
        const host = document.body.appendChild(document.createElement('div'));
        const program = compileSonnetProgram(lines, 'song');
        runtime = await SonnetPixiRuntime.create({ host, songSeed: 'song', program, theme: DEFAULT_THEME, tuning: DEFAULT_SONNET_TUNING,
            currentTime: motionValue(3), lyricsFontScale: 1, staticMode: false, transparentBackground: true, paused: true });
        const app = observed.apps[0];
        expect(app.canvas.dataset.lyrics).toBe('晨光点亮安静小路');
        const beforeHide = app.frames;
        await runtime.swapSong({ seed: 'song', program: compileSonnetProgram([], 'song'), theme: DEFAULT_THEME });
        expect(app.canvas.dataset.lyrics).toBe('');
        expect(app.frames).toBe(beforeHide + 1);
        const beforeShow = app.frames;
        await runtime.swapSong({ seed: 'song', program, theme: DEFAULT_THEME });
        expect(app.canvas.dataset.lyrics).toBe('晨光点亮安静小路');
        expect(app.frames).toBe(beforeShow + 1);
        expect(app.running).toBe(false);
        expect(app.starts).toBe(0);
    });

    it('真实VisualizerSonnet的showText更新在暂停3秒时清掉旧画面并可恢复', async () => {
        root = createRoot(document.body.appendChild(document.createElement('div')));
        const props = { lines, currentLineIndex: 0, currentTime: motionValue(3), audioPower: motionValue(0), theme: DEFAULT_THEME,
            audioBands: { bass: motionValue(0), lowMid: motionValue(0), mid: motionValue(0), vocal: motionValue(0), treble: motionValue(0) }, seed: 'song', paused: true };
        await act(async () => root!.render(React.createElement(VisualizerSonnet, { ...props, showText: true })));
        await act(async () => { await vi.waitFor(() => expect(observed.apps[0]?.canvas.dataset.lyrics).toBe('晨光点亮安静小路')); });
        const app = observed.apps[0];
        await act(async () => root!.render(React.createElement(VisualizerSonnet, { ...props, showText: false })));
        expect(app.canvas.dataset.lyrics).toBe('');
        await act(async () => root!.render(React.createElement(VisualizerSonnet, { ...props, showText: true })));
        expect(app.canvas.dataset.lyrics).toBe('晨光点亮安静小路');
        expect(app.running).toBe(false);
    });
});
