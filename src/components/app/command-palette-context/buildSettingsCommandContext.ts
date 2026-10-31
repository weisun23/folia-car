import type { CommandPaletteContext } from '../../command-palette/types';
import type { LyricStaffPolicy } from '../../../utils/lyrics/staffCreditsPolicy';
import type { ThemeGenerationSource } from '../../../services/themePreferences';
import { useAudioSettingsStore } from '../../../stores/useAudioSettingsStore';
import { useHifiSettingsStore } from '../../../stores/useHifiSettingsStore';
import { hifiEngine, useHifiEngineStore } from '../../../services/hifi/hifiEngine';
import { HIFI_PLATFORM } from '../../modal/settings/pages/hifi/options';
import { canOfferRuntimeDownload, isRuntimeInstalling } from '../../modal/settings/pages/hifi/runtimeState';
import { useDesktopSettingsStore } from '../../../stores/useDesktopSettingsStore';
import { useLocalLibrarySettingsStore } from '../../../stores/useLocalLibrarySettingsStore';
import { isLocalLibraryAutoScanSupported } from '../../../services/localLibraryAutoScan';
import { isPlaybackReportReady } from '../../../services/onlineMusic/playbackReportGate';
import { useLyricSettingsStore } from '../../../stores/useLyricSettingsStore';
import { useGridViewSettingsStore } from '../../../stores/useGridViewSettingsStore';
import { useMotionSettingsStore } from '../../../stores/useMotionSettingsStore';
import { usePlaybackEntryViewStore } from '../../../stores/usePlaybackEntryViewStore';
import { isGridLibraryActive } from '../../../library/app/gridLibraryActive';
import { usePonderStore } from '../../../stores/usePonderStore';
import { useHomeLayoutSettingsStore } from '../../../stores/useHomeLayoutSettingsStore';
import { usePlayerChromeSettingsStore } from '../../../stores/usePlayerChromeSettingsStore';
import { useSettingsModalStore } from '../../../stores/useSettingsModalStore';
import { useSleepTimerStore } from '../../../stores/useSleepTimerStore';
import { useTypographySettingsStore } from '../../../stores/useTypographySettingsStore';
import { useThemeQuickEditorStore } from '../../../stores/useThemeQuickEditorStore';
import { usePlayerBottomBarLayoutStore } from '../../../stores/usePlayerBottomBarLayoutStore';
import type { SongResult } from '../../../types';
import { cycleSubtitleContentMode } from '../../../utils/lyrics/alternateText';

// src/components/app/command-palette-context/buildSettingsCommandContext.ts
// The `settings` namespace of the palette context.
//
// Reads the domain stores itself rather than being handed ~46 value+setter pairs by App.tsx.
// The toggles call the stores' own handleToggle* — the builder used to re-implement each flip as
// `() => setX(!x)`, which is what forced App.tsx to pass both halves of every boolean.

/** The few members that genuinely live in App.tsx rather than in a store. */
export type SettingsCommandContextDeps = {
    currentSong: SongResult | null;

    toggleDaylightMode: () => void;
    /** Both compose handleSaveLyricFilterPattern; neither is a plain store setter. */
    cycleLyricStaffPolicy: () => void;
    cycleLyricStaffAbsorbMode: () => void;
    canGenerateAITheme: boolean;
    isGeneratingTheme: boolean;
    generateAITheme: () => void;
    themeGenerationSource: ThemeGenerationSource;
    setThemeGenerationSource: (source: ThemeGenerationSource) => void;
    /** A getter: the answer changes when a model download finishes, with nothing re-rendering. */
};

export const buildSettingsCommandContext = (
    deps: SettingsCommandContextDeps,
): CommandPaletteContext['settings'] => {
    const typography = useTypographySettingsStore.getState();
    const chrome = usePlayerChromeSettingsStore.getState();
    const desktop = useDesktopSettingsStore.getState();
    const audio = useAudioSettingsStore.getState();
    const sleepTimer = useSleepTimerStore.getState();
    const modal = useSettingsModalStore.getState();
    const themeQuickEditor = useThemeQuickEditorStore.getState();
    const entryView = usePlaybackEntryViewStore.getState();
    const ponder = usePonderStore.getState();

    return {
        openSettings: modal.openSettings,
        setAppLanguagePreference: modal.handleSetAppLanguagePreference,

        toggleDaylightMode: deps.toggleDaylightMode,
        toggleBottomSubtitleOverlay: () => typography.handleToggleHidePlayerTranslationSubtitle(
            !useTypographySettingsStore.getState().hidePlayerTranslationSubtitle,
        ),
        subtitleContentMode: typography.subtitleContentMode,
        cycleSubtitleContentMode: () => typography.handleSetSubtitleContentMode(
            cycleSubtitleContentMode(useTypographySettingsStore.getState().subtitleContentMode),
        ),
        toggleSubtitleOverlayBackground: () => typography.handleToggleSubtitleOverlayBackground(
            !useTypographySettingsStore.getState().subtitleOverlayBackground,
        ),
        playbackEntryView: entryView.playbackEntryView,
        setPlaybackEntryView: entryView.setPlaybackEntryView,
        isGridLibraryActive,
        ponderHintVisibility: ponder.ponderHintVisibility,
        setPonderHintVisibility: ponder.setPonderHintVisibility,
        togglePonderTouchButton: () => {
            const state = usePonderStore.getState();
            state.setShowPonderTouchButton(!state.showPonderTouchButton);
        },
        toggleRememberHomeCardPosition: () => {
            const home = useHomeLayoutSettingsStore.getState();
            home.handleToggleRememberHomeCardPosition(!home.rememberHomeCardPosition);
        },
        startPlayerBottomBarPositioning: usePlayerBottomBarLayoutStore.getState().requestPositioning,
        canStartPlayerBottomBarPositioning: Boolean(deps.currentSong) && !chrome.hidePlayerProgressBar,
        toggleAlwaysShowPlayerBackButton: () => chrome.handleToggleAlwaysShowPlayerBackButton(
            !usePlayerChromeSettingsStore.getState().alwaysShowPlayerBackButton,
        ),
        toggleGridViewFullBleedCover: () => useGridViewSettingsStore.getState().handleToggleGridViewFullBleedCover(
            !useGridViewSettingsStore.getState().gridViewFullBleedCover,
        ),
        toggleGridViewSquareCards: () => useGridViewSettingsStore.getState().handleToggleGridViewSquareCards(
            !useGridViewSettingsStore.getState().gridViewSquareCards,
        ),
        canUseGridViewSquareCards: () => useGridViewSettingsStore.getState().gridViewFullBleedCover,
        toggleFollowSystemReducedMotion: () => {
            const motion = useMotionSettingsStore.getState();
            motion.handleToggleFollowSystemReducedMotion(!motion.followSystemReducedMotion);
        },
        toggleAlwaysShowTrackSwitchButtons: () => chrome.handleToggleAlwaysShowTrackSwitchButtons(
            !usePlayerChromeSettingsStore.getState().alwaysShowTrackSwitchButtons,
        ),
        toggleAlwaysShowMainWindowTitlebar: () => chrome.handleToggleAlwaysShowMainWindowTitlebar(
            !usePlayerChromeSettingsStore.getState().alwaysShowMainWindowTitlebar,
        ),
        togglePlayerHeaderBlur: () => chrome.handleTogglePlayerHeaderBlur(
            !usePlayerChromeSettingsStore.getState().playerHeaderBlur,
        ),
        toggleHideFullscreenButton: () => chrome.handleToggleHideFullscreenButton(
            !usePlayerChromeSettingsStore.getState().hideFullscreenButton,
        ),
        toggleNativeMacFullscreenButton: () => chrome.handleToggleNativeMacFullscreenButton(
            !usePlayerChromeSettingsStore.getState().useNativeMacFullscreenButton,
        ),
        toggleAutoHideCursorWithPlayerChrome: () => chrome.handleToggleAutoHideCursorWithPlayerChrome(
            !usePlayerChromeSettingsStore.getState().autoHideCursorWithPlayerChrome,
        ),
        toggleHideCursorWhenIdle: () => chrome.handleToggleHideCursorWhenIdle(
            !usePlayerChromeSettingsStore.getState().hideCursorWhenIdle,
        ),
        toggleAutoPlayOnLaunch: () => audio.handleToggleAutoPlayOnLaunch(
            !useAudioSettingsStore.getState().autoPlayOnLaunch,
        ),
        toggleTranscodeFallback: () => audio.handleToggleTranscodeFallback(
            !useAudioSettingsStore.getState().enableTranscodeFallback,
        ),
        togglePlaybackFade: () => audio.handleTogglePlaybackFade(
            !useAudioSettingsStore.getState().playbackFadeEnabled,
        ),
        toggleAutoSkipUnplayable: () => audio.handleToggleAutoSkipUnplayable(
            !useAudioSettingsStore.getState().autoSkipUnplayable,
        ),
        canAutoScanLocalLibrary: isLocalLibraryAutoScanSupported,
        toggleLocalLibraryAutoScan: () => useLocalLibrarySettingsStore.getState().toggleAutoScan(),
        canReportPlayback: () => isPlaybackReportReady(),
        togglePlaybackReport: () => audio.handleToggleNeteaseScrobble(
            !useAudioSettingsStore.getState().neteaseScrobbleEnabled,
        ),
        modSystemEnabled: desktop.modSystemEnabled,
        sleepTimerEnabled: sleepTimer.sleepTimerEnabled,
        setSleepTimerEnabled: sleepTimer.handleToggleSleepTimer,
        sleepTimerHours: sleepTimer.sleepTimerHours,
        setSleepTimerHours: sleepTimer.handleSetSleepTimerHours,
        sleepTimerMinutes: sleepTimer.sleepTimerMinutes,
        setSleepTimerMinutes: sleepTimer.handleSetSleepTimerMinutes,
        sleepTimerDeadlineMs: sleepTimer.sleepTimerDeadlineMs,
        canGenerateAITheme: deps.canGenerateAITheme,
        isGeneratingTheme: deps.isGeneratingTheme,
        generateAITheme: deps.generateAITheme,
        openThemeQuickEditor: themeQuickEditor.openEditor,
        canOpenThemeQuickEditor: themeQuickEditor.canOpenEditor,
        themeGenerationSource: deps.themeGenerationSource,
        setThemeGenerationSource: deps.setThemeGenerationSource,
        lyricStaffPolicy: useLyricSettingsStore.getState().lyricStaffPolicy,
        cycleLyricStaffPolicy: deps.cycleLyricStaffPolicy,
        lyricStaffAbsorbMode: useLyricSettingsStore.getState().lyricStaffAbsorbMode,
        cycleLyricStaffAbsorbMode: deps.cycleLyricStaffAbsorbMode,
        // Read at the press, like the settings page: none of these rebuild the context.
        isHifiSupported: () => useHifiEngineStore.getState().supported,
        isHifiEnabled: () => useHifiSettingsStore.getState().enabled,
        isHifiVolumeConfirmed: () => useHifiSettingsStore.getState().volumeConfirmed,
        setHifiEnabled: enabled => useHifiSettingsStore.getState().setEnabled(enabled),
        toggleHifiExclusive: () => {
            const hifi = useHifiSettingsStore.getState();
            hifi.setExclusive(!hifi.exclusive);
        },
        toggleHifiNavidrome: () => {
            const hifi = useHifiSettingsStore.getState();
            hifi.setNavidrome(!hifi.navidrome);
        },
        toggleHifiSoftwareVolume: () => {
            const hifi = useHifiSettingsStore.getState();
            hifi.setSoftwareVolume(!hifi.softwareVolume);
        },
        // The HiFi page's runtime row asks the same questions (runtimeState.ts).
        canRedetectHifiRuntime: () => {
            const engine = useHifiEngineStore.getState();
            return engine.supported && !isRuntimeInstalling(engine.runtime, engine.installProgress);
        },
        redetectHifiRuntime: () => hifiEngine.detect(),
        canInstallHifiRuntime: () => {
            const engine = useHifiEngineStore.getState();
            return engine.supported && canOfferRuntimeDownload(engine.runtime, engine.installProgress, HIFI_PLATFORM);
        },
        installHifiRuntime: () => hifiEngine.install(),
    };
};
