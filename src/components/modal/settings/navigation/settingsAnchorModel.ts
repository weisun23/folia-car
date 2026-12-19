import type { SettingsSubviewId } from '../../../../stores/useSettingsModalStore';

// src/components/modal/settings/navigation/settingsAnchorModel.ts
// The places inside the settings that other code names: commands and links open the
// dialog on one of these. Each entry says which category's page the place is on, which a caller has
// to know before that page exists. The id itself is carried by a group or a row of the page:
// settingsAnchorCoverage.test.ts holds this table against the options the pages declare. The
// settings search finds a place by that group or row, under the page's name for it, and leaves it
// out where the page does not draw it (kit/options.ts); the table says nothing about either.

export const SETTINGS_ANCHOR_DEFINITIONS = {
    // pages/AppearancePage
    lyricsRenderer: { section: 'display' },
    carRandomStyles: { section: 'display' },
    themePresets: { section: 'display' },
    electronSettings: { section: 'display' },

    // pages/PlayerPage
    playbackEntryView: { section: 'display' },
    bottomUiSettings: { section: 'display' },
    stageTrackPill: { section: 'display' },
    labPlayerUi: { section: 'display' },

    // pages/HomePage：只保留网格触控曲库的实际设置。
    androidLibraryView: { section: 'display' },
    androidDirectoryView: { section: 'display' },
    androidFollowPlaying: { section: 'display' },
    androidSources: { section: 'account' },
    homeTabsVisibility: { section: 'display' },
    grid3dCardStyle: { section: 'display' },
    rememberHomeCardPosition: { section: 'display' },
    gridViewCardSettings: { section: 'display' },

    // pages/LyricsPage
    localLyricFormatOrder: { section: 'playback' },

    // pages/PlaybackPage, pages/LyricsPage, and the listening report on pages/IntegrationPage
    queueSettings: { section: 'playback' },
    replayGainSettings: { section: 'playback' },
    audioOutputSettings: { section: 'playback' },
    lyrics: { section: 'playback' },
    scrobbleSettings: { section: 'account' },


    // pages/GeneralPage, and the pinned commands on pages/InteractionPage
    languageSettings: { section: 'car' },
    pinnedCommands: { section: 'display' },

    // pages/GeneralPage (start-up and window)
    labWindowAndTools: { section: 'car' },
    // Android 原生设置及需确认清理的缓存行，普通 Web 不显示这些设置。
    carSettings: { section: 'car' },
    carUpdate: { section: 'car' },
    carCache: { section: 'car' },
    carCoverLoadConcurrency: { section: 'car' },
    carPerformance: { section: 'car' },

    // pages/InteractionPage
    gridActionButton: { section: 'display' },

    // pages/IntegrationPage — the desktop app and the web build draw stage mode with different
    // rows; it is one destination.
    navidrome: { section: 'account' },

    // pages/StoragePage, and the sync server on pages/IntegrationPage
    cacheDetails: { section: 'storage' },
    localLibraryWatch: { section: 'storage' },
    mediaCache: { section: 'storage' },
    r2Sync: { section: 'account' },

    // pages/StoragePage (backup and import)
    importExportTitle: { section: 'storage' },

    // pages/DesktopPage, and the update check on pages/GeneralPage

    // pages/GraphicsPage; the render GPU row only in the Windows desktop app.
    graphicsPerformance: { section: 'display' },
    graphicsMotion: { section: 'display' },

} as const satisfies Record<string, { section: SettingsSubviewId }>;

export type SettingsAnchorId = keyof typeof SETTINGS_ANCHOR_DEFINITIONS;

// 旧页面入口定位到原页首个保留分组，让已收进高级区域的设置仍能直接打开。
export const LEGACY_SETTINGS_ENTRY_ANCHORS: Partial<Record<SettingsSubviewId, SettingsAnchorId>> = {
    player: 'playbackEntryView', home: 'homeTabsVisibility', interaction: 'pinnedCommands', graphics: 'graphicsPerformance',
    lyrics: 'lyrics', general: 'languageSettings', integration: 'navidrome',
};

export const SETTINGS_ANCHOR_SECTION = Object.fromEntries(
    Object.entries(SETTINGS_ANCHOR_DEFINITIONS).map(([id, definition]) => [id, definition.section]),
) as Record<SettingsAnchorId, SettingsSubviewId>;

export const settingsAnchorSubview = (anchorId: SettingsAnchorId): SettingsSubviewId => (
    SETTINGS_ANCHOR_SECTION[anchorId]
);
