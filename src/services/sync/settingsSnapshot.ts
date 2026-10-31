import { useVisualizerSettingsStore, type VisualizerSettingsState } from '../../stores/useVisualizerSettingsStore';
import { useTypographySettingsStore, type TypographySettingsState } from '../../stores/useTypographySettingsStore';
import { useLyricSettingsStore, type LyricSettingsState } from '../../stores/useLyricSettingsStore';
import { useHomeLayoutSettingsStore, type HomeLayoutSettingsState } from '../../stores/useHomeLayoutSettingsStore';
import { usePlayerChromeSettingsStore, type PlayerChromeSettingsState } from '../../stores/usePlayerChromeSettingsStore';
import { useThemeSettingsStore, type ThemeSettingsState } from '../../stores/useThemeSettingsStore';
import type { SyncedSettingsRecord, SyncedVisualSettings } from './syncTypes';
import { SYNC_SCHEMA_VERSION } from './syncTypes';
import { applyVisualizerTuningsToSettings, collectVisualizerTunings } from '../../components/visualizer/tuningRegistry';

// src/services/sync/settingsSnapshot.ts
// Maps the settings stores to the syncable visual settings JSON document.
//
// The synced document is deliberately cross-domain — it is one visual config covering both the
// general settings and the visualizer ones — so this is the single place allowed to read both
// stores at once. The document's shape is unchanged by that split.

/** The two stores the synced visual document spans, read as one snapshot. */
export type SyncableSettingsState = VisualizerSettingsState
    & TypographySettingsState & LyricSettingsState
    & HomeLayoutSettingsState & PlayerChromeSettingsState & ThemeSettingsState;

export const readSyncableSettingsState = (): SyncableSettingsState => ({
    ...useVisualizerSettingsStore.getState(),
    ...useTypographySettingsStore.getState(),
    ...useLyricSettingsStore.getState(),
    ...useHomeLayoutSettingsStore.getState(),
    ...usePlayerChromeSettingsStore.getState(),
    ...useThemeSettingsStore.getState(),
});

export const buildSyncedVisualSettings = (state: SyncableSettingsState): SyncedVisualSettings => ({
    followSystemTheme: state.followSystemTheme,
    visualizerMode: state.visualizerMode,
    randomVisualizerModePerSong: state.randomVisualizerModePerSong,
    randomVisualizerModes: state.randomVisualizerModes,
    visualizerBackgroundMode: state.visualizerBackgroundMode,
    backgroundOpacity: state.backgroundOpacity,
    visualizerOpacity: state.visualizerOpacity,
    hidePlayerTranslationSubtitle: state.hidePlayerTranslationSubtitle,
    showSubtitleTranslation: state.showSubtitleTranslation,
    subtitleContentMode: state.subtitleContentMode,
    subtitleOverlayBackground: state.subtitleOverlayBackground,
    subtitleUpcomingLyricsBlur: state.subtitleUpcomingLyricsBlur,
    lyricsFontStyle: state.lyricsFontStyle,
    lyricsFontScale: state.lyricsFontScale,
    lyricsFontWeight: state.lyricsFontWeight,
    lyricsFontFallbackFamilies: state.lyricsFontFallbackFamilies,
    subtitleFontInheritsLyrics: state.subtitleFontInheritsLyrics,
    subtitleFontStyle: state.subtitleFontStyle,
    subtitleFontWeight: state.subtitleFontWeight,
    subtitleFontFamily: state.subtitleFontFamily,
    subtitleFontFallbackFamilies: state.subtitleFontFallbackFamilies,
    visualizerTunings: collectVisualizerTunings(state as unknown as Record<string, unknown>),
    // Frozen: the 13 lyric-style tunings below predate the visualizerTunings bundle, which carries any
    // new style. Do not add a lyric style here.
    classicTuning: state.classicTuning,
    // With the one switch an older build reads (toStoredSmartBeat).
    homeLayoutStyle: state.homeLayoutStyle,
    grid3dCardStyle: state.grid3dCardStyle,
});

export const buildSyncedSettingsRecord = (
    state: SyncableSettingsState,
    updatedAt = new Date().toISOString(),
): SyncedSettingsRecord => ({
    schemaVersion: SYNC_SCHEMA_VERSION,
    updatedAt,
    data: buildSyncedVisualSettings(state),
});

export const getSyncedSettingsSignature = (state: SyncableSettingsState) => (
    JSON.stringify(buildSyncedVisualSettings(state))
);

export const applySyncedVisualSettings = (
    state: SyncableSettingsState,
    settings: SyncedVisualSettings,
) => {
    if (settings.followSystemTheme !== undefined) state.setFollowSystemTheme(Boolean(settings.followSystemTheme));
    if (settings.visualizerMode !== undefined) state.handleSetVisualizerMode(settings.visualizerMode, { preserveRandom: true });
    if (settings.randomVisualizerModes !== undefined) state.handleSetRandomVisualizerModes(settings.randomVisualizerModes);
    if (settings.randomVisualizerModePerSong !== undefined) state.handleToggleRandomVisualizerModePerSong(Boolean(settings.randomVisualizerModePerSong));
    if (settings.visualizerBackgroundMode === null) {
        state.handleResetVisualizerBackgroundMode();
    } else if (settings.visualizerBackgroundMode !== undefined) {
        state.handleSetVisualizerBackgroundMode(settings.visualizerBackgroundMode);
    }
    if (settings.backgroundOpacity !== undefined) state.handleSetBackgroundOpacity(settings.backgroundOpacity);
    if (settings.visualizerOpacity !== undefined) state.handleSetVisualizerOpacity(settings.visualizerOpacity);
    if (settings.hidePlayerTranslationSubtitle !== undefined) state.handleToggleHidePlayerTranslationSubtitle(Boolean(settings.hidePlayerTranslationSubtitle));
    if (settings.showSubtitleTranslation !== undefined) state.handleToggleShowSubtitleTranslation(Boolean(settings.showSubtitleTranslation));
    if (settings.subtitleContentMode !== undefined) state.handleSetSubtitleContentMode(settings.subtitleContentMode);
    if (settings.subtitleOverlayBackground !== undefined) state.handleToggleSubtitleOverlayBackground(Boolean(settings.subtitleOverlayBackground));
    if (settings.subtitleUpcomingLyricsBlur !== undefined) state.handleToggleSubtitleUpcomingLyricsBlur(Boolean(settings.subtitleUpcomingLyricsBlur));
    if (settings.lyricsFontStyle !== undefined) state.handleSetLyricsFontStyle(settings.lyricsFontStyle);
    if (settings.lyricsFontScale !== undefined) state.handleSetLyricsFontScale(settings.lyricsFontScale);
    if (settings.lyricsFontWeight !== undefined) state.handleSetLyricsFontWeight(settings.lyricsFontWeight);
    if (settings.lyricsFontFallbackFamilies !== undefined) state.handleSetLyricsFontFallbackFamilies(settings.lyricsFontFallbackFamilies);
    if (settings.subtitleFontInheritsLyrics !== undefined) state.handleSetSubtitleFontInheritsLyrics(Boolean(settings.subtitleFontInheritsLyrics));
    if (settings.subtitleFontStyle !== undefined) state.handleSetSubtitleFontStyle(settings.subtitleFontStyle);
    if (settings.subtitleFontWeight !== undefined) state.handleSetSubtitleFontWeight(settings.subtitleFontWeight);
    if (settings.subtitleFontFamily !== undefined) state.handleSetSubtitleFontFamily(settings.subtitleFontFamily);
    if (settings.subtitleFontFallbackFamilies !== undefined) state.handleSetSubtitleFontFallbackFamilies(settings.subtitleFontFallbackFamilies);
    if (settings.visualizerTunings !== undefined) {
        applyVisualizerTuningsToSettings(state as unknown as Record<string, unknown>, settings.visualizerTunings);
    }
    // Frozen: the 13 lyric-style tunings below predate the visualizerTunings bundle, which carries any
    // new style. Do not add a lyric style here.
    if (settings.visualizerTunings === undefined && settings.classicTuning !== undefined) state.handleSetClassicTuning(settings.classicTuning as Parameters<SyncableSettingsState['handleSetClassicTuning']>[0]);
    if (settings.homeLayoutStyle !== undefined) state.handleSetHomeLayoutStyle(settings.homeLayoutStyle);
    if (settings.grid3dCardStyle !== undefined) state.handleSetGrid3dCardStyle(settings.grid3dCardStyle);
};
