// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { motionValue } from 'framer-motion';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SettingsModal from '../../../src/components/modal/SettingsModal';
import { DEFAULT_THEME } from '../../../src/services/baseThemes';

// 使用真实设置容器验证页面/弹窗语义与背景点击，不加载外部数据及预览场景。
const platform = vi.hoisted(() => ({ android: true }));
vi.mock('../../../src/android/nativeBridge', () => ({ isAndroidCar: () => platform.android }));
vi.mock('../../../src/android/aiSettings', () => ({ hasAndroidAiCredentials: () => false, readAndroidAiSettings: async () => ({}) }));
vi.mock('../../../src/services/db', () => ({ getCacheUsageByCategory: async () => ({}), clearCacheByCategory: vi.fn() }));
vi.mock('../../../src/components/visualizer/window/VisPlayground', () => ({ default: () => null }));
vi.mock('../../../src/components/modal/ThemePark', () => ({ default: () => null }));
vi.mock('../../../src/components/modal/LyricFilterSettingsModal', () => ({ default: () => null }));
vi.mock('../../../src/components/modal/settings/GlobalLyricOffsetModal', () => ({ default: () => null }));
vi.mock('../../../src/components/modal/AiHelpPromptModal', () => ({ AiHelpPromptModal: () => null }));
vi.mock('../../../src/components/modal/ReleaseNotesDialog', () => ({ default: () => null }));
vi.mock('../../../src/components/modal/settings/pages', () => ({ SETTINGS_PAGES: {}, SETTINGS_PAGE_OPTIONS: {} }));
vi.mock('../../../src/components/modal/settings/pages/HelpPage', () => ({ default: () => null }));
vi.mock('../../../src/hooks/useMediaQuery', () => ({ useMediaQuery: () => false }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
beforeEach(() => { platform.android = true; vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} }); });
afterEach(() => { act(() => root?.unmount()); root = undefined; document.body.replaceChildren(); vi.unstubAllGlobals(); });

const mount = async (onClose: () => void) => {
    const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    await act(async () => root!.render(React.createElement(SettingsModal, { onClose, theme: DEFAULT_THEME, bgMode: 'default',
        onApplyDefaultTheme: vi.fn(), hasCustomTheme: false, themeParkInitialTheme: { dark: DEFAULT_THEME, light: DEFAULT_THEME },
        isCustomThemePreferred: false, songThemeAutoSwitchEnabled: false, songThemeAutoGenerateEnabled: false,
        onSaveCustomTheme: vi.fn(), onSaveAiTheme: vi.fn(), onApplyCustomTheme: vi.fn(), onToggleCustomThemePreferred: vi.fn(),
        onToggleSongThemeAutoSwitch: vi.fn(), themeGenerationSource: 'cover', onChangeThemeGenerationSource: vi.fn(),
        onToggleSongThemeAutoGenerate: vi.fn(), loadLyricFilterPreview: async () => null, currentLyrics: null,
        lyricCurrentTime: motionValue(0), onSaveLyricFilterPattern: vi.fn(), onAudioOutputDeviceChange: () => true,
        replayGainMode: 'off', onReplayGainModeChange: vi.fn() })));
    return host;
};

describe('Android设置完整页', () => {
    it.each([true, false])('Android=%s复用设置内容，只有Web背景点击可关闭', async android => {
        platform.android = android;
        const onClose = vi.fn();
        const host = await mount(onClose);
        const shell = host.querySelector<HTMLElement>('[data-car-window-overlay]')!;
        const panel = host.querySelector<HTMLElement>('[data-car-settings-window]')!;
        expect(shell.hasAttribute('data-car-settings-page')).toBe(android);
        expect(panel.getAttribute('role')).toBe(android ? 'region' : 'dialog');
        expect(panel.getAttribute('aria-modal')).toBe(android ? null : 'true');
        act(() => { shell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); shell.click(); });
        expect(onClose).toHaveBeenCalledTimes(android ? 0 : 1);
        act(() => panel.querySelector<HTMLButtonElement>('header button')!.click());
        expect(onClose).toHaveBeenCalledTimes(android ? 1 : 2);
    });
});
