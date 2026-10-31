import { useEffect, type Dispatch, type SetStateAction } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { StatusMessage } from '../types';
import { restoreUploadedLyricsFont } from '../services/customLyricsFont';
import { resolveVisualizerBackgroundMode } from '../stores/visualizerSettingsPersistence';
import i18n from '../i18n/config';
import { useTypographySettingsStore } from '../stores/useTypographySettingsStore';
import { resolveStoredCustomLyricsFont } from '../stores/useTypographySettingsStore';
import { readSystemThemeIsDaylight } from '../stores/useThemeSettingsStore';
import { useThemeSettingsStore } from '../stores/useThemeSettingsStore';
import { useDesktopSettingsStore } from '../stores/useDesktopSettingsStore';

export { resolveStoredCustomLyricsFont, resolveVisualizerBackgroundMode };

export function useAppPreferences() {
    const followSystemTheme = useThemeSettingsStore(state => state.followSystemTheme);

    const setDesktopPreferenceSnapshot = useDesktopSettingsStore(state => state.setDesktopPreferenceSnapshot);
    const clearLyricsCustomFontAfterRestoreFailure = useTypographySettingsStore(state => state.clearLyricsCustomFontAfterRestoreFailure);
    const lyricsCustomFont = useTypographySettingsStore(state => state.lyricsCustomFont);
    const isDaylight = useThemeSettingsStore(state => state.isDaylight);
    const setDaylightPreferenceFromSystem = useThemeSettingsStore(state => state.setDaylightPreferenceFromSystem);

    useEffect(() => {
        const root = document.documentElement;
        if (isDaylight) {
            root.style.setProperty('--scrollbar-track', '#cccbcc');
            root.style.setProperty('--scrollbar-thumb', '#ecececff');
            root.style.setProperty('--scrollbar-thumb-hover', '#ffffffff');
        } else {
            root.style.setProperty('--scrollbar-track', '#18181b');
            root.style.setProperty('--scrollbar-thumb', '#3f3f46');
            root.style.setProperty('--scrollbar-thumb-hover', '#52525b');
        }
    }, [isDaylight]);

    // Keep the persisted daylight value in sync with OS changes only while auto-follow is enabled.
    useEffect(() => {
        if (!followSystemTheme || typeof window.matchMedia !== 'function') {
            return;
        }

        const mediaQuery = window.matchMedia('(prefers-color-scheme: light)');
        const syncWithSystemTheme = (isLight: boolean) => {
            setDaylightPreferenceFromSystem(isLight);
        };

        const handleSystemThemeChange = (event: MediaQueryListEvent) => {
            syncWithSystemTheme(event.matches);
        };

        const initialSystemTheme = readSystemThemeIsDaylight();
        if (initialSystemTheme !== null) {
            syncWithSystemTheme(initialSystemTheme);
        }

        if (typeof mediaQuery.addEventListener === 'function') {
            mediaQuery.addEventListener('change', handleSystemThemeChange);
            return () => mediaQuery.removeEventListener('change', handleSystemThemeChange);
        }

        mediaQuery.addListener(handleSystemThemeChange);
        return () => mediaQuery.removeListener(handleSystemThemeChange);
    }, [followSystemTheme, setDaylightPreferenceFromSystem]);

    useEffect(() => {
        if (!window.electron?.getSettings) {
            return;
        }

        let isCancelled = false;

        const syncDesktopPreferences = async () => {
            try {
                const settings = await window.electron!.getSettings();
                if (!isCancelled) {
                    setDesktopPreferenceSnapshot(settings);
                }
            } catch {
                // Ignore desktop preference sync failures and keep local fallback.
            }
        };

        void syncDesktopPreferences();
        return () => {
            isCancelled = true;
        };
    }, [setDesktopPreferenceSnapshot]);









    useEffect(() => {
        if (lyricsCustomFont?.source !== 'uploaded' || !lyricsCustomFont.fontId) {
            return;
        }

        let isCancelled = false;

        const restoreUploadedFont = async () => {
            try {
                const restoredFont = await restoreUploadedLyricsFont(lyricsCustomFont.fontId!);
                if (isCancelled) {
                    return;
                }

                if (!restoredFont) {
                    clearLyricsCustomFontAfterRestoreFailure({
                        type: 'info',
                        text: i18n.t('notifications.uploadedFontUnavailable'),
                    });
                }
            } catch (error) {
                console.warn('[Preferences] Failed to restore uploaded lyrics font:', error);
                if (isCancelled) {
                    return;
                }

                clearLyricsCustomFontAfterRestoreFailure({
                    type: 'error',
                    text: i18n.t('notifications.uploadedFontLoadFailed'),
                });
            }
        };

        void restoreUploadedFont();
        return () => {
            isCancelled = true;
        };
    }, [clearLyricsCustomFontAfterRestoreFailure, lyricsCustomFont?.fontId, lyricsCustomFont?.source]);












}
