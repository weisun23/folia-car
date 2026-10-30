import { useCallback } from 'react';
import type React from 'react';
import { omni } from '../../../../services/onlineMusic/omni';
import { playbackFade } from '../../../../services/playbackFade';
import type { ReplayGainMode } from '../../../../types';
import { getReplayGainModeLabel } from '../../../../utils/appPlaybackHelpers';
import { setStatusMessage as setStatusMsg } from '../../../../stores/useStatusMessageStore';
import { setReplayGainMode } from '../../../../stores/usePlaybackStore';
import { useStableActionSurface } from '../../../../hooks/useStableCallbacks';
import { usePlaybackStore } from '../../../../stores/usePlaybackStore';
import { setIsPanelOpen, useAppViewStore } from '../../../../stores/useAppViewStore';
import { useAudioSettingsStore } from '../../../../stores/useAudioSettingsStore';
import { errorFields } from '../../../../utils/errorText';
import { hifiTransport, isHifiRoute } from '../../../../services/hifi/hifiPlayback';

// src/components/app/playback/bridges/usePlaybackInteractionBridge.ts

type UsePlaybackInteractionBridgeParams = {
    audioRef: React.RefObject<HTMLAudioElement | null>;
    /**
     * Whether an automix blend is sounding, which settles play-vs-pause on its own.
     *
     * `audioRef` is the ACTIVE deck, and mid-blend that is the track ARRIVING - silent for the whole
     * lead while it loads, and `ended` on the outgoing deck by the tail end of the fade. Either way
     * the element reads "not playing", so pressing pause was taken for "start it": the blend was
     * dropped and the next song jumped straight in. There is no such thing as a paused blend to
     * toggle out of - every pause path cancels one - so an audible blend can only mean pause.
     */
    isTransitionAudible?: () => boolean;
    handleNextTrack: () => Promise<void> | void;
    pausePlayback: () => void;
    resumePlayback: () => Promise<void>;
};

// 连接播放按钮、面板触摸与私人FM操作。
export function usePlaybackInteractionBridge({
    audioRef,
    isTransitionAudible,
    handleNextTrack,
    pausePlayback,
    resumePlayback,
}: UsePlaybackInteractionBridgeParams) {
    // Read here rather than passed in: all store fields or a module-level motion signal.
    const isPanelOpen = useAppViewStore(state => state.isPanelOpen);
    const currentSong = usePlaybackStore(state => state.currentSong);
    const audioSrc = usePlaybackStore(state => state.audioSrc);
    const isFmMode = usePlaybackStore(state => state.isFmMode);
    const playerState = usePlaybackStore(state => state.playerState);
    const handleToggleLoopMode = useAudioSettingsStore(state => state.handleToggleLoopMode);

    // resumePlayback rethrows after showing the error toast so awaiting callers can react, but
    // togglePlay is fire-and-forget: without this the rejection escapes as an unhandled promise
    // rejection with no media context. Log the element state that explains why play() failed
    // (expired online stream, ended element with an empty queue, decode error, ...).
    const startPlaybackFromInteraction = useCallback(() => {
        void resumePlayback().catch(error => {
            const audioElement = audioRef.current;
            console.error('[Playback] Resume from interaction failed', {
                ...errorFields(error),
                audioSrc: audioSrc ?? null,
                songId: currentSong?.id ?? null,
                playerState,
                paused: audioElement?.paused ?? null,
                ended: audioElement?.ended ?? null,
                currentTime: audioElement?.currentTime ?? null,
                duration: audioElement?.duration ?? null,
                readyState: audioElement?.readyState ?? null,
                networkState: audioElement?.networkState ?? null,
                mediaErrorCode: audioElement?.error?.code ?? null,
                mediaErrorMessage: audioElement?.error?.message ?? null,
            });
        });
    }, [audioRef, audioSrc, currentSong, playerState, resumePlayback]);

    const togglePlay = useCallback((event?: React.MouseEvent | KeyboardEvent) => {
        event?.stopPropagation();

        // mpv plays this song: the deck below is silent and has no source. No fades on that route.
        if (isHifiRoute()) {
            if (hifiTransport.isPaused()) {
                startPlaybackFromInteraction();
            } else {
                pausePlayback();
            }
            return;
        }

        // The element is still playing while a pause fades out, so the check below would read it as
        // playing and pause again. A second press during the fade is a resume.
        if (playbackFade.isFadingOut()) {
            startPlaybackFromInteraction();
            return;
        }

        if (isTransitionAudible?.()) {
            pausePlayback();
            return;
        }

        if (audioRef.current) {
            if (!audioRef.current.paused && !audioRef.current.ended) {
                pausePlayback();
            } else {
                startPlaybackFromInteraction();
            }
        }
    }, [audioRef, audioSrc, isTransitionAudible, pausePlayback, playerState, startPlaybackFromInteraction]);

    const toggleLoop = useCallback((event?: React.MouseEvent) => {
        event?.stopPropagation();
        handleToggleLoopMode();
    }, [handleToggleLoopMode]);

    const handleChangeReplayGainMode = useCallback((mode: ReplayGainMode) => {
        setReplayGainMode(mode);
        setStatusMsg({ type: 'info', text: getReplayGainModeLabel(mode) });
    }, [setReplayGainMode, setStatusMsg]);

    const handleContainerClick = useCallback(() => {
        if (isPanelOpen) {
            setIsPanelOpen(false);
        }
    }, [isPanelOpen, setIsPanelOpen]);

    const handleFmTrash = useCallback(async () => {
        // 没有「不喜欢」的 provider 不做任何事：按钮已经置灰，快捷键也不该只是悄悄切歌。
        if (currentSong && isFmMode && omni.canDislikeSong(currentSong)) {
            try {
                await omni.dislikeSong(currentSong);
            } catch (error) {
                void error;
            }
            void handleNextTrack();
        }
    }, [currentSong, handleNextTrack, isFmMode]);

    // Wrapped so the callbacks this hook hands back keep one identity for the app's lifetime. They
    // are all invoked from events or effects, and their churn was what kept every build*Model memo
    // in App.tsx from ever holding - see useStableCallbacks.ts.
    return useStableActionSurface({
        togglePlay,
        toggleLoop,
        handleChangeReplayGainMode,
        handleContainerClick,
        handleFmTrash,
    });
}
