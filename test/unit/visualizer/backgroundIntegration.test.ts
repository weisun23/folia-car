// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { motionValue } from 'framer-motion';
import VisualizerBackgroundRenderer from '../../../src/components/visualizer/backgrounds/VisualizerBackgroundRenderer';
import { getVisualizerBackgroundRegistryEntry } from '../../../src/components/visualizer/backgrounds/registry';
import type { VisualizerBackgroundRenderProps } from '../../../src/components/visualizer/backgrounds/definition';
import { BUILTIN_VISUALIZER_BACKGROUND_MODES } from '../../../src/types/visualizerModes';
import type { Theme } from '../../../src/types';
import VisualizerRenderer from '../../../src/components/visualizer/VisualizerRenderer';
import { VisualizerBackdropLayers } from '../../../src/components/visualizer/VisualizerBackdrop';
import { getVisualizerRegistryEntry } from '../../../src/components/visualizer/registry';
import type { VisualizerSharedProps } from '../../../src/components/visualizer/definition';
import { useVisualizerBackgroundConfig } from '../../../src/components/visualizer/useVisualizerBackgroundConfig';
import { useVisualizerSettingsStore } from '../../../src/stores/useVisualizerSettingsStore';
import { useVisualizerAssetStore } from '../../../src/stores/useVisualizerAssetStore';
import type { VisualizerBackgroundConfig } from '../../../src/components/visualizer/backgrounds/definition';
const DEFAULT_THEME_DARK = { name: '夜间', backgroundColor: '#112233', primaryColor: '#ffffff', accentColor: '#abcdef', secondaryColor: '#888888', fontStyle: 'sans', animationIntensity: 'normal', wordColors: [], lyricsIcons: [] } as Theme;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const props = { theme: DEFAULT_THEME_DARK, isDaylight: false, audioPower: motionValue(0), audioBands: {}, staticMode: true, paused: true } as VisualizerBackgroundRenderProps;
let root: Root | undefined;
let container: HTMLDivElement | undefined;

const render = async (element: React.ReactNode) => {
    container ??= document.createElement('div');
    root ??= createRoot(container);
    await act(async () => root!.render(element));
    await act(async () => { await vi.dynamicImportSettled(); });
};

afterEach(async () => {
    await act(async () => root?.unmount());
    root = undefined;
    container = undefined;
    vi.restoreAllMocks();
});

describe('车机背景集成', () => {
    it('当前歌曲封面加入原背景注册表，并显示清晰封面', async () => {
        expect(BUILTIN_VISUALIZER_BACKGROUND_MODES).toContain('cover');
        await render(React.createElement(VisualizerBackgroundRenderer, { ...props, config: { mode: 'cover', common: { opacity: 0.75 } }, coverUrl: 'https://example.com/cover.jpg' }));
        expect(container?.querySelector('img')?.getAttribute('src')).toBe('https://example.com/cover.jpg');
    });

    it('关闭背景时不挂载选中效果', async () => {
        const entry = getVisualizerBackgroundRegistryEntry('common');
        const renderEffect = vi.spyOn(entry, 'render');
        await render(React.createElement(VisualizerBackgroundRenderer, { ...props, config: { mode: 'common', common: { opacity: 0 } } }));
        expect(renderEffect).not.toHaveBeenCalled();
        expect(container?.childElementCount).toBe(0);
    });

    it('背景渲染失败后保留静态主题背景且允许切换恢复', async () => {
        const entry = getVisualizerBackgroundRegistryEntry('common');
        vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.spyOn(entry, 'render').mockImplementation(() => { throw new Error('背景运行时失败'); });
        await render(React.createElement(VisualizerBackgroundRenderer, { ...props, config: { mode: 'common' } }));
        expect(container?.querySelector('[data-visualizer-background-fallback]')).not.toBeNull();
        await render(React.createElement(VisualizerBackgroundRenderer, { ...props, config: { mode: 'cover' }, coverUrl: 'https://example.com/recovered.jpg' }));
        expect(container?.querySelector('img')?.getAttribute('src')).toBe('https://example.com/recovered.jpg');
    });

    it('关闭背景会立即卸载已经运行的背景层', async () => {
        const cleanup = vi.fn();
        const Effect = () => { React.useEffect(() => cleanup, []); return React.createElement('div', { 'data-active-background': true }); };
        vi.spyOn(getVisualizerBackgroundRegistryEntry('common'), 'render').mockImplementation(() => React.createElement(Effect));
        const layerProps = { theme: props.theme, audioPower: props.audioPower, audioBands: props.audioBands, renderBackground: true };
        await render(React.createElement(VisualizerBackdropLayers, { ...layerProps, sharedProps: { background: { mode: 'common', common: { opacity: 0.75 } } } }));
        expect(container?.querySelector('[data-active-background]')).not.toBeNull();
        await render(React.createElement(VisualizerBackdropLayers, { ...layerProps, sharedProps: { background: { mode: 'common', common: { opacity: 0 } } } }));
        expect(cleanup).toHaveBeenCalledTimes(1);
        expect(container?.childElementCount).toBe(0);
    });

    it('背景懒加载拒绝时也显示轻量背景', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const FailedBackground = React.lazy(() => Promise.reject(new Error('背景资源加载失败')));
        vi.spyOn(getVisualizerBackgroundRegistryEntry('sora'), 'render').mockReturnValue(React.createElement(FailedBackground));
        await render(React.createElement(VisualizerBackgroundRenderer, { ...props, config: { mode: 'sora' } }));
        expect(container?.querySelector('[data-visualizer-background-fallback]')).not.toBeNull();
    });

    it('背景配置桥接原调参、通用开关、URL和图片资产', async () => {
        const settingsBefore = useVisualizerSettingsStore.getState();
        const assetsBefore = useVisualizerAssetStore.getState();
        const customImage = { id: 'custom', name: '图片', url: 'blob:custom' };
        useVisualizerSettingsStore.setState({ visualizerBackgroundMode: 'nomand', backgroundOpacity: 0.45, disableVisualizerVignette: true, disableVisualizerGeometricBackground: true });
        useVisualizerAssetStore.setState({ monetBackgroundImage: customImage });
        let config: VisualizerBackgroundConfig | undefined;
        const ReadConfig = () => { config = useVisualizerBackgroundConfig(); return null; };
        try {
            await render(React.createElement(ReadConfig));
            expect(config?.common).toMatchObject({ opacity: 0.45, disableVignette: true, disableGeometricBackground: true });
            expect(config?.customImage).toBe(customImage);
            expect(config?.monet?.tuning).toBe(settingsBefore.monetBackgroundTuning);
            expect(config?.nomand?.tuning).toBe(settingsBefore.nomandBackgroundTuning);
            expect(config?.latent?.tuning).toBe(settingsBefore.latentBackgroundTuning);
            expect(config?.sora?.tuning).toBe(settingsBefore.soraBackgroundTuning);
            expect(config?.url).toEqual({ items: settingsBefore.urlBackgroundList, selectedId: settingsBefore.urlBackgroundSelectedId });
        } finally {
            await act(async () => { root?.unmount(); });
            root = undefined;
            useVisualizerSettingsStore.setState(settingsBefore);
            useVisualizerAssetStore.setState(assetsBefore);
        }
    });

    it('歌词运行时失败后显示经典样式，并能继续切换', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.spyOn(getVisualizerRegistryEntry('cadenza'), 'render').mockImplementation(() => { throw new Error('歌词运行时失败'); });
        vi.spyOn(getVisualizerRegistryEntry('classic'), 'render').mockReturnValue(React.createElement('div', { 'data-classic-recovery': true }));
        vi.spyOn(getVisualizerRegistryEntry('still'), 'render').mockReturnValue(React.createElement('div', { 'data-still-recovery': true }));
        const styleProps = { ...props, currentTime: motionValue(0), currentLineIndex: -1, lines: [], showHarmonySubtitle: false, background: { common: { opacity: 0 } } } as unknown as VisualizerSharedProps;
        await render(React.createElement(VisualizerRenderer, { ...styleProps, mode: 'cadenza' }));
        expect(container?.querySelector('[data-classic-recovery]')).not.toBeNull();
        await render(React.createElement(VisualizerRenderer, { ...styleProps, mode: 'still' }));
        expect(container?.querySelector('[data-still-recovery]')).not.toBeNull();
    });

    it('默认歌词资源加载失败仍保留纯文字画面', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const FailedClassic = React.lazy(() => Promise.reject(new Error('默认歌词资源不可用')));
        vi.spyOn(getVisualizerRegistryEntry('classic'), 'render').mockReturnValue(React.createElement(FailedClassic));
        const styleProps = { ...props, currentTime: motionValue(0), currentLineIndex: -1, lines: [], songTitle: '当前歌曲', showHarmonySubtitle: false, background: { common: { opacity: 0 } } } as unknown as VisualizerSharedProps;
        await render(React.createElement(VisualizerRenderer, { ...styleProps, mode: 'classic' }));
        expect(container?.querySelector('[data-visualizer-style-fallback]')?.textContent).toBe('当前歌曲');
    });
});
