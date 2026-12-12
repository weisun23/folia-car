import { createContext, useContext } from 'react';
import type React from 'react';
import type { ReplayGainMode, ThemeMode } from '../../../../types';
import type { NavidromeServerProfile } from '../../../../types/navidrome';
import type { ThemeGenerationSource } from '../../../../services/themePreferences';
import type { ConfigThemeControls } from './storage/visualConfigTransfer';

// src/components/modal/settings/pages/settingsPageContext.ts
// What a settings page gets from the dialog. A setting that lives in a store is read from its store
// by the page itself; this carries only what the dialog or the app shell holds: theme state that is
// not in a store, the dialogs a row opens, and the state the dialog keeps while it is open.

/** The kinds of data the app keeps on disk, each of which can be cleared on its own. */
export type CacheCategory = 'playlist' | 'lyrics' | 'cover' | 'media' | 'analysis' | 'volumeBalance';

/** A provider key the desktop app keeps in its main process. */
export type AiApiKeyName = 'GEMINI_API_KEY' | 'OPENAI_API_KEY';

/** The desktop app's settings file, as far as the settings dialog reads and writes it. */
export type ElectronSettingsState = {
    /** Drafts of a replacement key: a saved key never reaches the renderer. */
    GEMINI_API_KEY: string;
    GEMINI_API_MODEL: string;
    AI_PROVIDER_PRESET: string;
    OPENAI_API_KEY: string;
    OPENAI_API_URL: string;
    OPENAI_API_MODEL: string;
    OPENAI_API_TEMPERATURE: string;
    OPENAI_API_STREAM: boolean;
    AI_PROVIDER: string;
    USE_SYSTEM_PROXY_FOR_AI: boolean;
};

export type SettingsPageContextValue = {
    /** Running in the desktop app. */
    isElectron: boolean;
    /** Theme state and actions that the app shell owns. */
    themeControls: {
        bgMode: ThemeMode;
        hasCustomTheme: boolean;
        isCustomThemePreferred: boolean;
        songThemeAutoSwitchEnabled: boolean;
        songThemeAutoGenerateEnabled: boolean;
        themeGenerationSource: ThemeGenerationSource;
        /** Whether the AI provider has a saved key; without one the AI source cannot be chosen. */
        aiApiKeyStatus: 'loading' | 'configured' | 'missing';
        onApplyDefaultTheme: () => void;
        onApplyCustomTheme: () => void;
        onToggleCustomThemePreferred: (enabled: boolean) => void;
        onToggleSongThemeAutoSwitch: (enabled: boolean) => void;
        onToggleSongThemeAutoGenerate: (enabled: boolean) => void;
        onChangeThemeGenerationSource: (source: ThemeGenerationSource) => void;
    };
    /** Opens the lyric animation workbench over the dialog. */
    onOpenVisPlayground: () => void;
    /** Opens the theme colour editor over the dialog. */
    onOpenThemePark: () => void;

    /**
     * State the dialog itself holds (the desktop app's settings file, the Navidrome form, cache
     * sizes) and what the app shell hands it, grouped by the page that first read it. It holds
     * only keys a page reads.
     */
    viewProps: {
        /** The app shell's theme state and actions that a config of the visual settings carries. */
        appearance: ConfigThemeControls;
        /** Playback state the app shell owns, and the two lyric dialogs the dialog opens. */
        playback: {
            onAudioOutputDeviceChange: (deviceId: string) => Promise<boolean> | boolean;
            onOpenGlobalLyricOffsetSettings: () => void;
            onOpenLyricFilterSettings: () => void;
            replayGainMode: ReplayGainMode;
            onReplayGainModeChange: (mode: ReplayGainMode) => void;
        };
        integration: {
            /** The Navidrome connection form, which the dialog holds while it is open. */
            navidrome: {
                navidromeConfigured: boolean;
                navidromeEnabled: boolean;
                navidromePassword: string;
                navidromeServerProfile: NavidromeServerProfile | null;
                navidromeTestStatus: 'idle' | 'testing' | 'success' | 'failed';
                navidromeUrl: string;
                navidromeUsername: string;
                /** A Docker deployment set a preset account and the form is not on it: the preset can be put back. */
                navidromeCanRestorePreset: boolean;
                navidromeRestoreFailed: boolean;
                navidromeRestoring: boolean;
                /** The saved connection is the deployment's preset account. */
                navidromeUsesPreset: boolean;
                onRestoreNavidromePreset: () => Promise<void> | void;
                onClearNavidrome: () => void;
                onToggleNavidrome: (enabled: boolean) => void;
                setNavidromePassword: (value: string) => void;
                setNavidromeUrl: (value: string) => void;
                setNavidromeUsername: (value: string) => void;
                testNavidromeConnection: () => Promise<void> | void;
            };
        };
        /** What the app keeps on disk: the sizes the dialog measured, and clearing one kind. */
        storage: {
            cacheDirectory: string;
            cacheDirectoryIsDefault: boolean;
            cacheDirectoryStatus: 'idle' | 'choosing';
            cacheSizes: Record<CacheCategory, string>;
            /** The kind being cleared now. */
            isCleaning: CacheCategory | null;
            mediaCount: number;
            onChooseCacheDirectory: () => void;
            /** 等待清理和统计刷新完成；失败交由页面提示并中止全部清理。 */
            onClear: (category: CacheCategory) => Promise<void>;
            /** 分平台清理后，刷新缓存页中按类别统计的数字。 */
            onRefreshUsage: () => Promise<void>;
        };
        desktop: {
            /** AI主题配置及保存状态。 */
            model: {

                electronSaveStatus: 'idle' | 'saving' | 'saved';
                electronSettings: ElectronSettingsState;

                /** Removes a saved key from the main process at once. */
                onClearAiApiKey: (key: AiApiKeyName) => Promise<void> | void;

                onSaveElectronSettings: () => Promise<void> | void;

                /** Which provider keys the main process has saved. */
                savedAiApiKeys: Record<AiApiKeyName, boolean>;
                /** The endpoint the saved OpenAI-compatible key is sent to, and only to. */
                savedOpenAIKeyEndpoint: string | null;
                setElectronSettings: React.Dispatch<React.SetStateAction<ElectronSettingsState>>;
            };
            preferences: {
                openPlayerOnLaunch: boolean;
                onToggleOpenPlayerOnLaunch: (enabled: boolean) => void;
            };
        };
    };
};

export const SettingsPageContext = createContext<SettingsPageContextValue | null>(null);

export const useSettingsPage = (): SettingsPageContextValue => {
    const value = useContext(SettingsPageContext);
    if (!value) {
        throw new Error('[Settings] A settings page was rendered outside the settings dialog.');
    }
    return value;
};
