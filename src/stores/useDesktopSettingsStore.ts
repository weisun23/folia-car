import { create } from 'zustand';
import { getStoredBoolean, setStoredBoolean } from './storagePrimitives';
import { setStatusMessage } from './useStatusMessageStore';
import i18n from '../i18n/config';

// 保留车机仍在使用的扩展开关和启动页偏好，继续沿用原有存储键。
export const MOD_SYSTEM_ENABLED_STORAGE_KEY = 'mod_system_enabled';
export const OPEN_PLAYER_ON_LAUNCH_STORAGE_KEY = 'open_player_on_launch';

type DesktopSettingsState = {
    modSystemEnabled: boolean;
    openPlayerOnLaunch: boolean;
    setDesktopPreferenceSnapshot: (settings: { MOD_SYSTEM_ENABLED?: unknown }) => void;
    handleToggleModSystem: (enable: boolean) => void;
    handleToggleOpenPlayerOnLaunch: (enable: boolean) => void;
};

/** 车机共用的扩展能力和启动页设置。 */
export const useDesktopSettingsStore = create<DesktopSettingsState>((set) => ({
    modSystemEnabled: getStoredBoolean(MOD_SYSTEM_ENABLED_STORAGE_KEY, false),
    openPlayerOnLaunch: getStoredBoolean(OPEN_PLAYER_ON_LAUNCH_STORAGE_KEY, false),
    setDesktopPreferenceSnapshot: (settings) => {
        if (typeof settings.MOD_SYSTEM_ENABLED === 'boolean') {
            setStoredBoolean(MOD_SYSTEM_ENABLED_STORAGE_KEY, settings.MOD_SYSTEM_ENABLED);
            set({ modSystemEnabled: settings.MOD_SYSTEM_ENABLED });
        }
    },
    handleToggleModSystem: (enable) => {
        setStoredBoolean(MOD_SYSTEM_ENABLED_STORAGE_KEY, enable);
        set({ modSystemEnabled: enable });
        if (window.electron?.saveSettings) void window.electron.saveSettings('MOD_SYSTEM_ENABLED', enable);
    },
    handleToggleOpenPlayerOnLaunch: (enable) => {
        setStoredBoolean(OPEN_PLAYER_ON_LAUNCH_STORAGE_KEY, enable);
        set({ openPlayerOnLaunch: enable });
        setStatusMessage({ type: 'info', text: i18n.t('notifications.' + (enable ? 'openPlayerOnLaunch' : 'openHomeOnLaunch')) });
    },
}));

/** 为现有装配入口提供仍然有效的设置快照。 */
export const selectDesktopSettingsSnapshot = (state: DesktopSettingsState) => ({
    modSystemEnabled: state.modSystemEnabled,
    openPlayerOnLaunch: state.openPlayerOnLaunch,
    handleToggleModSystem: state.handleToggleModSystem,
    handleToggleOpenPlayerOnLaunch: state.handleToggleOpenPlayerOnLaunch,
    setDesktopPreferenceSnapshot: state.setDesktopPreferenceSnapshot,
});
