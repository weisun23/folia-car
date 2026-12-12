import type { CommandPaletteContext } from '../../command-palette/types';
import { useVisualizerSettingsStore } from '../../../stores/useVisualizerSettingsStore';
import { useInteractionSettingsStore } from '../../../stores/useInteractionSettingsStore';
import { useLyricSegmentationStore } from '../../../stores/useLyricSegmentationStore';
import { getVisualizerRegistryEntry } from '../../visualizer/registry';
import { isLyricSegmentationAiAvailable } from '../../../services/aiText';
import type { LyricSegmentationActions } from '../playback/createLyricSegmentationActions';

// src/components/app/command-palette-context/buildVisualizerCommandContext.ts
// The `visualizer` namespace. Almost entirely store-backed: App.tsx used to relay all seven
// members, and now only supplies the two segmentation actions, which need the lyric setter.

export const buildVisualizerCommandContext = (
    lyricSegmentationActions: LyricSegmentationActions,
): CommandPaletteContext['visualizer'] => {
    const visualizer = useVisualizerSettingsStore.getState();
    const interaction = useInteractionSettingsStore.getState();
    return {
        visualizerMode: visualizer.visualizerMode,
        visualizerBackgroundMode: visualizer.visualizerBackgroundMode,
        setVisualizerMode: visualizer.handleSetVisualizerMode,
        visualizerPickerKeepOpen: interaction.visualizerPickerKeepOpen,
        setVisualizerPickerKeepOpen: interaction.setVisualizerPickerKeepOpen,
        toggleRandomVisualizerModePerSong: () => visualizer.handleToggleRandomVisualizerModePerSong(
            !useVisualizerSettingsStore.getState().randomVisualizerModePerSong,
        ),
        toggleGlowBlurQuantize: () => visualizer.handleToggleGlowBlurQuantize(
            !useVisualizerSettingsStore.getState().glowBlurQuantize,
        ),
        setVisualizerBackgroundMode: visualizer.handleSetVisualizerBackgroundMode,
        usesWordSegmentation: Boolean(getVisualizerRegistryEntry(visualizer.visualizerMode).usesWordSegmentation),
        lyricSegmentation: {
            record: useLyricSegmentationStore.getState().record,
            isAiAvailable: isLyricSegmentationAiAvailable(),
            save: lyricSegmentationActions.save,
            reset: lyricSegmentationActions.reset,
        },
    };
};
