import { create } from 'zustand';
import type React from 'react';
import { getStoredBoolean, setStoredBoolean } from './storagePrimitives';

// src/stores/useAppChromeStore.ts
// 标题栏、播放页控件、面板提示和开发者浮层的运行状态。
//
// Distinct from usePlayerChromeSettingsStore, which holds the persisted *preferences* about that
// chrome (always-show buttons, auto-hide, and so on). This store is what the chrome is doing right
// now. Only `isPlayerChromeHidden` outlives a session, and it keeps its original storage key.
//
// Split out of App.tsx, which owned all eight as useState and handed them down.

export const PLAYER_CHROME_HIDDEN_STORAGE_KEY = 'player_chrome_hidden';

type AppChromeState = {
    isTitlebarRevealed: boolean;

    isPlayerPanelGuideHotspotActive: boolean;
    /** Persisted: the listener's last choice of a bare lyrics page. */
    isPlayerChromeHidden: boolean;
    isDevDebugOverlayVisible: boolean;
    isMemoryMonitorVisible: boolean;

    setIsTitlebarRevealed: React.Dispatch<React.SetStateAction<boolean>>;

    setIsPlayerPanelGuideHotspotActive: React.Dispatch<React.SetStateAction<boolean>>;
    setIsPlayerChromeHidden: React.Dispatch<React.SetStateAction<boolean>>;
    setIsDevDebugOverlayVisible: React.Dispatch<React.SetStateAction<boolean>>;
    setIsMemoryMonitorVisible: React.Dispatch<React.SetStateAction<boolean>>;
};

/** Consumers pass the updater form (`setX(prev => !prev)`), so resolve it the way useState does. */
const resolve = (next: React.SetStateAction<boolean>, previous: boolean) => (
    typeof next === 'function' ? (next as (prev: boolean) => boolean)(previous) : next
);

export const useAppChromeStore = create<AppChromeState>((set, get) => ({
    isTitlebarRevealed: false,

    isPlayerPanelGuideHotspotActive: false,
    isPlayerChromeHidden: getStoredBoolean(PLAYER_CHROME_HIDDEN_STORAGE_KEY, false),
    isDevDebugOverlayVisible: false,
    isMemoryMonitorVisible: false,

    setIsTitlebarRevealed: (next) => set({ isTitlebarRevealed: resolve(next, get().isTitlebarRevealed) }),

    setIsPlayerPanelGuideHotspotActive: (next) => set({ isPlayerPanelGuideHotspotActive: resolve(next, get().isPlayerPanelGuideHotspotActive) }),
    // Written through on every change, the way App.tsx's effect used to.
    setIsPlayerChromeHidden: (next) => {
        const hidden = resolve(next, get().isPlayerChromeHidden);
        setStoredBoolean(PLAYER_CHROME_HIDDEN_STORAGE_KEY, hidden);
        set({ isPlayerChromeHidden: hidden });
    },
    setIsDevDebugOverlayVisible: (next) => set({ isDevDebugOverlayVisible: resolve(next, get().isDevDebugOverlayVisible) }),
    setIsMemoryMonitorVisible: (next) => set({ isMemoryMonitorVisible: resolve(next, get().isMemoryMonitorVisible) }),
}));

// Module-level handles for the assembly layer; actions need no subscription.
export const setIsDevDebugOverlayVisible: AppChromeState['setIsDevDebugOverlayVisible'] = (next) => useAppChromeStore.getState().setIsDevDebugOverlayVisible(next);
export const setIsMemoryMonitorVisible: AppChromeState['setIsMemoryMonitorVisible'] = (next) => useAppChromeStore.getState().setIsMemoryMonitorVisible(next);
