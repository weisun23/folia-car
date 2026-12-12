import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { motionValue } from 'framer-motion';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_THEME } from '@/services/baseThemes';
import type { CommandPaletteContext } from '@/components/command-palette/types';
import type { VisualizerBackgroundMode, VisualizerMode } from '@/types';

const runtime = vi.hoisted(() => ({ native: true, preview: {} as Record<string, unknown>, livePicture: vi.fn(), styleInit: vi.fn(), backgroundInit: vi.fn() }));
vi.mock('@/android/nativeBridge', () => ({ isAndroidCar: () => runtime.native }));
vi.mock('react-i18next', async importOriginal => ({ ...await importOriginal<object>(), useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/components/modal/settings/kit/Popover', () => ({ Popover: ({ children }: { children: React.ReactNode }) => React.createElement('div', null, children) }));
vi.mock('@/components/modal/settings/kit/usePicturesInView', () => ({ usePicturesInView: (_root: unknown, values: string) => new Set(values.split('\n')) }));
vi.mock('@/components/visualizer/preview/LyricPreviewContext', async importOriginal => ({
    ...await importOriginal<object>(), useLyricPreview: () => runtime.preview, useWindowSize: () => ({ width: 1280, height: 720 }),
}));
vi.mock('@/components/visualizer/preview/LivePicture', async importOriginal => ({
    ...await importOriginal<object>(), useBoxSize: () => ({ width: 640, height: 360 }),
    // 模拟缩略图进入制作/悬停态，立即请求真实style子树，以捕获任何意外挂载。
    default: ({ children }: { children: (running: boolean) => React.ReactNode }) => { runtime.livePicture(); return React.createElement('div', null, children(true)); },
}));
vi.mock('@/components/visualizer/backgrounds/VisualizerBackgroundRenderer', () => ({
    default: () => { runtime.backgroundInit(); return React.createElement('div', { 'data-background-init': true }); },
}));

import QuickEffectPicker from '@/components/panelTab/QuickEffectPicker';
import { PictureGrid } from '@/components/modal/settings/kit/PictureGrid';
import { drawLyricStyleChoice } from '@/components/visualizer/random/lyricStyleChoices';
import BackgroundPicture from '@/components/visualizer/preview/BackgroundPicture';
import { VISUALIZER_REGISTRY } from '@/components/visualizer/registry';
import { VISUALIZER_BACKGROUND_REGISTRY } from '@/components/visualizer/backgrounds/registry';
import PickerSurfaceView from '@/components/command-palette/surfaces/PickerSurfaceView';
import { buildPickerMatches } from '@/components/command-palette/commands/pickerOptions';
import VisPlaygroundSampleStage from '@/components/visualizer/window/VisPlaygroundSampleStage';
import VisualizerRenderer from '@/components/visualizer/VisualizerRenderer';

const styleOptions = VISUALIZER_REGISTRY.map(entry => ({ value: entry.mode, label: entry.labelFallback }));
const backgroundOptions = VISUALIZER_BACKGROUND_REGISTRY.map(entry => ({ value: entry.mode, label: entry.labelFallback }));

beforeEach(() => {
    vi.restoreAllMocks();
    runtime.native = true;
    runtime.livePicture.mockClear();
    runtime.styleInit.mockClear();
    runtime.backgroundInit.mockClear();
    const audioBands = { bass: motionValue(0), lowMid: motionValue(0), mid: motionValue(0), vocal: motionValue(0), treble: motionValue(0), spectrum: motionValue(new Uint8Array(64)) };
    runtime.preview = {
        theme: DEFAULT_THEME, isDaylight: false, look: { lyricsFontScale: 1, visualizerTunings: {} }, stage: { width: 1280, height: 720 }, making: true,
        background: { mode: 'common' }, clock: { currentTime: motionValue(0), audioPower: motionValue(0), audioBands, currentLineIndex: -1,
            placeholder: { id: 'default', lines: [], loopDuration: 120, title: '预览', coverUrl: null } },
    };
    for (const entry of VISUALIZER_REGISTRY) {
        vi.spyOn(entry, 'render').mockImplementation(() => { runtime.styleInit(entry.mode); return React.createElement('div', { 'data-selected-renderer': entry.mode }); });
    }
});

describe('车机模式选择缩略图不初始化真实效果', () => {
    it('打开播放面板样式选择器时仅绘制全部glyph', () => {
        const html = renderToStaticMarkup(React.createElement(QuickEffectPicker<VisualizerMode>, { anchorRef: { current: null }, open: true, onClose: vi.fn(),
            value: 'classic', options: styleOptions, picture: drawLyricStyleChoice, onChange: vi.fn(), label: '样式', moreLabel: '更多' }));
        expect(html.match(/role="radio"/g)).toHaveLength(styleOptions.length);
        expect(html).toContain('<svg');
        expect(runtime.livePicture).not.toHaveBeenCalled();
        expect(runtime.styleInit).not.toHaveBeenCalled();
    });

    it('设置工作台的样式和背景货架均只绘制glyph', () => {
        const style = renderToStaticMarkup(React.createElement(PictureGrid<VisualizerMode>, { value: 'classic', options: styleOptions, picture: drawLyricStyleChoice, columns: 3, onChange: vi.fn(), label: '样式' }));
        const background = renderToStaticMarkup(React.createElement(PictureGrid<VisualizerBackgroundMode>, { value: 'common', options: backgroundOptions,
            picture: (mode, state) => React.createElement(BackgroundPicture, { mode, ...state }), columns: 3, onChange: vi.fn(), label: '背景' }));
        expect(style.match(/role="radio"/g)).toHaveLength(styleOptions.length);
        expect(background.match(/role="radio"/g)).toHaveLength(7);
        expect(style).toContain('<svg');
        expect(background).toContain('<svg');
        expect(runtime.livePicture).not.toHaveBeenCalled();
        expect(runtime.styleInit).not.toHaveBeenCalled();
        expect(runtime.backgroundInit).not.toHaveBeenCalled();
    });

    it.each(['visualizer', 'background'] as const)('命令%s选择器保持glyph列表且不创建renderer', kind => {
        const context = {
            shared: { t: (key: string, fallback?: string) => fallback ?? key },
            visualizer: { visualizerPickerKeepOpen: false },
        } as CommandPaletteContext;
        const html = renderToStaticMarkup(React.createElement(PickerSurfaceView, { kind, matches: buildPickerMatches(kind, context, ''), activeIndex: 0,
            setActiveIndex: vi.fn(), executeMatch: vi.fn(async () => true), isDaylight: false, isExecuting: false, theme: DEFAULT_THEME, currentMode: kind === 'visualizer' ? 'classic' : 'common' }));
        expect(html).toContain('data-picker-mode=');
        expect(html).toContain('<svg');
        expect(runtime.livePicture).not.toHaveBeenCalled();
        expect(runtime.styleInit).not.toHaveBeenCalled();
        expect(runtime.backgroundInit).not.toHaveBeenCalled();
    });

    it('Native当前选中的大预览仍通过真实样式渲染入口', () => {
        const html = renderToStaticMarkup(React.createElement(VisPlaygroundSampleStage, { children: React.createElement(VisualizerRenderer, {
            mode: 'classic', currentTime: motionValue(0), currentLineIndex: -1, lines: [], theme: DEFAULT_THEME,
            audioPower: motionValue(0), audioBands: {} as never, isPreviewMode: true, hideTranslationSubtitle: true, showHarmonySubtitle: false,
            background: { mode: 'common', transparent: false },
        }) }));
        expect(html).toContain('data-selected-renderer="classic"');
        expect(html).toContain('data-background-init="true"');
        expect(runtime.styleInit).toHaveBeenCalledWith('classic');
        expect(runtime.backgroundInit).toHaveBeenCalledOnce();
        expect(runtime.livePicture).not.toHaveBeenCalled();
    });

    it('普通Web缩略图继续请求原实时效果', () => {
        runtime.native = false;
        renderToStaticMarkup(drawLyricStyleChoice('monet', { visible: true, chosen: false, active: true }));
        renderToStaticMarkup(React.createElement(BackgroundPicture, { mode: 'latent', visible: true, chosen: false, active: true }));
        expect(runtime.livePicture).toHaveBeenCalledTimes(2);
        expect(runtime.styleInit).toHaveBeenCalledWith('monet');
        expect(runtime.backgroundInit).toHaveBeenCalledOnce();
    });
});
