import { create } from 'zustand';
import { getStoredBoolean, setStoredBoolean } from './storagePrimitives';
import { setStatusMessage } from './useStatusMessageStore';
import i18n from '../i18n/config';

// 车机启动页偏好继续沿用原有存储键。
export const OPEN_PLAYER_ON_LAUNCH_STORAGE_KEY = 'open_player_on_launch';

type DesktopSettingsState = {
    openPlayerOnLaunch: boolean;
    handleToggleOpenPlayerOnLaunch: (enable: boolean) => void;
};

/** 车机启动页设置。 */
export const useDesktopSettingsStore = create<DesktopSettingsState>((set) => ({
    openPlayerOnLaunch: getStoredBoolean(OPEN_PLAYER_ON_LAUNCH_STORAGE_KEY, false),
    handleToggleOpenPlayerOnLaunch: (enable) => {
        setStoredBoolean(OPEN_PLAYER_ON_LAUNCH_STORAGE_KEY, enable);
        set({ openPlayerOnLaunch: enable });
        setStatusMessage({ type: 'info', text: i18n.t('notifications.' + (enable ? 'openPlayerOnLaunch' : 'openHomeOnLaunch')) });
    },
}));

/** 为现有装配入口提供仍然有效的设置快照。 */
export const selectDesktopSettingsSnapshot = (state: DesktopSettingsState) => ({
    openPlayerOnLaunch: state.openPlayerOnLaunch,
    handleToggleOpenPlayerOnLaunch: state.handleToggleOpenPlayerOnLaunch,
});
