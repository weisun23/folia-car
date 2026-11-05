// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PlayerPage, { OPTIONS as PLAYER_OPTIONS } from '../../../src/components/modal/settings/pages/PlayerPage';
import GraphicsPage, { OPTIONS as GRAPHICS_OPTIONS } from '../../../src/components/modal/settings/pages/GraphicsPage';
import PlaybackPage, { OPTIONS as PLAYBACK_OPTIONS } from '../../../src/components/modal/settings/pages/PlaybackPage';
import { isDrawnHere, type SettingsOptionDef } from '../../../src/components/modal/settings/kit/options';
import { usePlayerChromeSettingsStore } from '../../../src/stores/usePlayerChromeSettingsStore';
import { useAudioSettingsStore } from '../../../src/stores/useAudioSettingsStore';
import SoundTiles from '../../../src/components/panelTab/controls/SoundTiles';
import AudioEqualizerDialog from '../../../src/components/panelTab/AudioEqualizerDialog';
import InteractionPage from '../../../src/components/modal/settings/pages/InteractionPage';
import { COMMAND_PALETTE_COMMANDS, getAvailableCommandPaletteCommands, isCommandPaletteCommandEnabled } from '../../../src/components/command-palette/commandRegistry';
import { createSuiteChromeCommand } from '../../../src/components/command-palette/commandFactories';
import type { CommandPaletteContext } from '../../../src/components/command-palette/types';
import { useSettingsModalStore } from '../../../src/stores/useSettingsModalStore';
import { DEFAULT_PINNED_COMMAND_IDS, PINNED_COMMANDS_STORAGE_KEY } from '../../../src/components/command-palette/pinnedCommandPreferences';
import { omni } from '../../../src/services/onlineMusic/omni';
import ReplayGainControl from '../../../src/components/panelTab/ReplayGainControl';

// 同时验证实际页面与搜索可见性，防止只过滤索引而继续显示无效控件。
const platform = vi.hoisted(() => ({ android: true }));
const outputDevice = vi.hoisted(() => ({ render: vi.fn() }));
const commandChoices = vi.hoisted(() => ({ values: [] as string[] }));
vi.mock('../../../src/android/nativeBridge', () => ({ isAndroidCar: () => platform.android }));
vi.mock('react-i18next', async importOriginal => ({ ...await importOriginal<object>(),
    useTranslation: () => ({ t: (key: string) => key, i18n: { resolvedLanguage: 'zh-CN' } }),
}));
vi.mock('../../../src/components/modal/settings/pages/pictures', () => ({ EntryViewPicture: () => null }));
vi.mock('../../../src/components/modal/settings/kit/Select', () => ({ Select: ({ value, options }: { value: string; options: { value: string; label: string }[] }) => {
    commandChoices.values.push(...options.map(option => option.value));
    return React.createElement('span', { 'data-selected-command': value }, options.find(option => option.value === value)?.label);
} }));
vi.mock('../../../src/components/shared/Sheet', () => ({ default: ({ isOpen }: { isOpen: boolean }) =>
    isOpen ? React.createElement('div', { 'data-equalizer-dialog': true }) : null,
}));
vi.mock('../../../src/components/modal/settings/pages/settingsPageContext', () => ({ useSettingsPage: () => ({
    isElectron: false, viewProps: { playback: { replayGainMode: 'off', onReplayGainModeChange: vi.fn(), onAudioOutputDeviceChange: vi.fn() } },
}) }));
vi.mock('../../../src/components/modal/settings/pages/AudioOutputDeviceRow', () => ({ default: ({ option }: { option: SettingsOptionDef }) => {
    outputDevice.render();
    return React.createElement('div', { 'data-settings-row': option.id });
} }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const roots: Root[] = [];
const render = (component: React.FC) => {
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    roots.push(root);
    act(() => root.render(React.createElement(component)));
    return host.innerHTML;
};
const row = (id: string) => `data-settings-row="${id}"`;
const visibleIds = (options: SettingsOptionDef[]) => options.filter(option => isDrawnHere(option, { isElectron: false })
    && isDrawnHere(option.group, { isElectron: false })).map(option => option.id);
const DESKTOP_PLAYER_ROWS = ['autoHidePlayerChrome', 'autoHideCursorWithPlayerChrome', 'hideCursorWhenIdle',
    'playerBottomBarOffset', 'playerBottomBarReposition', 'hidePlayerProgressBar', 'alwaysShowTrackSwitchButtons'];
const WEB_AUDIO_ROWS = ['audioOutputDevice', 'replayGainSettings', 'playbackFade'];
afterEach(() => {
    act(() => roots.splice(0).forEach(root => root.unmount()));
    document.body.replaceChildren();
    platform.android = true;
    outputDevice.render.mockClear();
    commandChoices.values = [];
    useSettingsModalStore.setState({ pinnedCommandIds: [...DEFAULT_PINNED_COMMAND_IDS] });
    vi.restoreAllMocks();
});

describe('车机播放与显示设置的有效入口', () => {
    it.each([true, false])('歌词来源页的音频增益与设置页使用相同原生能力（Android=%s）', android => {
        platform.android = android;
        const html = render(() => React.createElement(ReplayGainControl, { mode: 'off', onChangeMode: vi.fn() }));
        expect(html.includes('localMusic.replayGainTitle')).toBe(!android);
    });
    it('原生页面与搜索都隐藏被车机控制逻辑覆盖的项目，保留有效控件和旧偏好', () => {
        usePlayerChromeSettingsStore.setState({ autoHidePlayerChrome: true, playerBottomBarOffset: 96 });
        const html = render(PlayerPage);
        for (const id of DESKTOP_PLAYER_ROWS) {
            expect(html).not.toContain(row(id));
            expect(visibleIds(PLAYER_OPTIONS)).not.toContain(id);
        }
        for (const id of ['playerControlSlots', 'stageTrackPillMode', 'hidePlayerTranslationSubtitle', 'hidePlayerRightPanelButton']) {
            expect(html).toContain(row(id));
            expect(visibleIds(PLAYER_OPTIONS)).toContain(id);
        }
        expect(usePlayerChromeSettingsStore.getState().playerBottomBarOffset).toBe(96);
        expect(usePlayerChromeSettingsStore.getState().autoHidePlayerChrome).toBe(true);
    });

    it('原生播放不挂载输出设备，也不暴露 WebAudio 设置，保留队列行为', () => {
        const html = render(PlaybackPage);
        for (const id of WEB_AUDIO_ROWS) {
            expect(html).not.toContain(row(id));
            expect(visibleIds(PLAYBACK_OPTIONS)).not.toContain(id);
        }
        expect(outputDevice.render).not.toHaveBeenCalled();
        expect(html).toContain(row('queueDefaultBehavior'));
        expect(html).toContain(row('autoSkipUnplayable'));
    });

    it('移除无消费者的混音转场，保留光晕兼容和仍在使用的降动效设置', () => {
        const html = render(GraphicsPage);
        expect(html).not.toContain(row('reduceMotionTransitionOverlay'));
        expect(visibleIds(GRAPHICS_OPTIONS)).not.toContain('reduceMotionTransitionOverlay');
        expect(html).toContain('options.glowBlurQuantizeCar');
        expect(html).not.toContain('chromium-fd-exhaustion');
        for (const id of ['glowBlurQuantize', 'reduceMotionCollectionMorph', 'reduceMotionUiMicroMotion', 'reduceMotionSettingsScroll']) {
            expect(html).toContain(row(id));
            expect(visibleIds(GRAPHICS_OPTIONS)).toContain(id);
        }
    });

    it('普通 Web 保留桌面播放控件、音频选项与原有动效设置', () => {
        platform.android = false;
        usePlayerChromeSettingsStore.setState({ autoHidePlayerChrome: true });
        const player = render(PlayerPage);
        for (const id of DESKTOP_PLAYER_ROWS) {
            expect(player).toContain(row(id));
            expect(visibleIds(PLAYER_OPTIONS)).toContain(id);
        }
        const playback = render(PlaybackPage);
        for (const id of WEB_AUDIO_ROWS) {
            expect(playback).toContain(row(id));
            expect(visibleIds(PLAYBACK_OPTIONS)).toContain(id);
        }
        expect(outputDevice.render).toHaveBeenCalledOnce();
        expect(render(GraphicsPage)).toContain(row('reduceMotionTransitionOverlay'));
        expect(visibleIds(GRAPHICS_OPTIONS)).toContain('reduceMotionTransitionOverlay');
    });

    it.each([true, false])('音效入口与弹窗按原生音频能力过滤，循环仍可操作（Android=%s）', android => {
        platform.android = android;
        const toggleLoop = vi.fn();
        const html = render(() => React.createElement(SoundTiles, { loopMode: 'all', onToggleLoop: toggleLoop, loopToggleDisabled: false }));
        expect(html.includes('ui.equalizerTitle')).toBe(!android);
        expect(html).toContain(android ? 'grid-cols-1' : 'grid-cols-2');
        const loop = document.body.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')!;
        act(() => loop.click());
        expect(toggleLoop).toHaveBeenCalledOnce();
        act(() => useAudioSettingsStore.getState().openAudioEqualizer());
        expect(render(() => React.createElement(AudioEqualizerDialog, { isDaylight: false })).includes('data-equalizer-dialog')).toBe(!android);
    });

    it.each([true, false])('命令搜索和固定命令下拉一致过滤无效音频功能，保留暂未进入界面的动作（Android=%s）', android => {
        platform.android = android;
        const commands = getAvailableCommandPaletteCommands().map(command => command.id);
        render(InteractionPage);
        const unavailable = ['playback-equalizer', 'settings-audio-output', 'settings-toggle-playback-fade',
            ...['off', 'track', 'album', 'auto'].map(mode => `playback-replaygain-${mode}`),
            ...['flat', 'lofi', 'radio', 'hall', 'vocal', 'bass', 'custom1', 'custom2'].map(mode => `playback-sound-preset-${mode}`)];
        for (const id of unavailable) {
            expect(commands.includes(id), id).toBe(!android);
            expect(commandChoices.values.includes(id), id).toBe(!android);
        }
        for (const id of ['playback-loop', 'playback-volume-up', 'playback-like', 'playback-clear-queue', 'playback-fm-mode',
            'settings-toggle-gridview-square-cards', 'home-explore', 'settings-now-playing-card-position',
            'grid-sort-file-name', 'directory-play-selection', 'artist-play-top-songs']) {
            expect(commands).toContain(id);
            expect(commandChoices.values).toContain(id);
        }
    });

    it.each([true, false])('固定配置可枚举动态动作，实际菜单仍按音源、界面和动作能力过滤（Android=%s）', android => {
        platform.android = android;
        const capabilities = vi.spyOn(omni, 'getActiveCapabilities').mockReturnValue({ explore: false } as ReturnType<typeof omni.getActiveCapabilities>);
        const context = {
            scope: { view: 'home', grid: null, directory: null, artist: null, chrome: null },
            playback: { isPersonalFmModeSupported: false },
            settings: { isGridLibraryActive: () => false, canUseGridViewSquareCards: () => false },
        } as unknown as CommandPaletteContext;
        const command = (id: string) => COMMAND_PALETTE_COMMANDS.find(item => item.id === id)!;
        for (const id of ['playback-fm-mode', 'settings-toggle-gridview-square-cards', 'home-explore',
            'settings-now-playing-card-position', 'grid-sort-file-name', 'directory-play-selection', 'artist-play-top-songs']) {
            expect(isCommandPaletteCommandEnabled(command(id)), id).toBe(true);
            expect(isCommandPaletteCommandEnabled(command(id), context), id).toBe(false);
        }
        context.playback.isPersonalFmModeSupported = true;
        expect(isCommandPaletteCommandEnabled(command('playback-fm-mode'), context)).toBe(true);
        context.settings.isGridLibraryActive = () => true;
        expect(isCommandPaletteCommandEnabled(command('settings-toggle-gridview-square-cards'), context)).toBe(false);
        context.settings.canUseGridViewSquareCards = () => true;
        expect(isCommandPaletteCommandEnabled(command('settings-toggle-gridview-square-cards'), context)).toBe(true);
        capabilities.mockReturnValue({ explore: true } as ReturnType<typeof omni.getActiveCapabilities>);
        expect(isCommandPaletteCommandEnabled(command('home-explore'), context)).toBe(true);
        for (const [surface, id, action] of [
            ['grid', 'grid-sort-file-name', 'sort-file-name'],
            ['directory', 'directory-play-selection', 'play-selection'],
            ['artist', 'artist-play-top-songs', 'play-top-songs'],
        ] as const) {
            Object.assign(context.scope, { [surface]: { getState: () => ({ availableActions: [] }) } });
            expect(isCommandPaletteCommandEnabled(command(id), context)).toBe(false);
            Object.assign(context.scope, { [surface]: { getState: () => ({ availableActions: [action] }) } });
            expect(isCommandPaletteCommandEnabled(command(id), context)).toBe(true);
        }
        const suite = createSuiteChromeCommand('fixture', { id: 'action', title: '动作', description: '测试动作', keywords: ['动作'] });
        expect(isCommandPaletteCommandEnabled(suite)).toBe(true);
        expect(isCommandPaletteCommandEnabled(suite, context)).toBe(false);
        Object.assign(context.scope, { chrome: { suiteId: 'other', isAvailable: () => true } });
        expect(isCommandPaletteCommandEnabled(suite, context)).toBe(false);
        Object.assign(context.scope, { chrome: { suiteId: 'fixture', isAvailable: () => true } });
        expect(isCommandPaletteCommandEnabled(suite, context)).toBe(true);
    });

    it.each([true, false])('旧固定值保留名称和存储，失效值仅在原槽位显示（Android=%s）', android => {
        platform.android = android;
        useSettingsModalStore.setState({ pinnedCommandIds: ['playback-fm-mode', 'settings-toggle-gridview-square-cards', 'playback-equalizer'] });
        const saved = JSON.stringify(useSettingsModalStore.getState().pinnedCommandIds);
        localStorage.setItem(PINNED_COMMANDS_STORAGE_KEY, saved);
        const html = render(InteractionPage);
        for (const id of ['playback-fm-mode', 'settings-toggle-gridview-square-cards', 'playback-equalizer']) {
            expect(html).toContain(`data-selected-command="${id}"`);
            expect(html).toContain(`commandPalette.commands.${id}.title`);
            expect(commandChoices.values.filter(value => value === id)).toHaveLength(1);
        }
        expect(localStorage.getItem(PINNED_COMMANDS_STORAGE_KEY)).toBe(saved);
        expect(JSON.stringify(useSettingsModalStore.getState().pinnedCommandIds)).toBe(saved);
        expect(getAvailableCommandPaletteCommands().some(command => command.id === 'playback-equalizer')).toBe(!android);
    });
});
