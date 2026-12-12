import { useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type React from 'react';
import { omni } from '../../../../services/onlineMusic/omni';
import { playbackFade } from '../../../../services/playbackFade';
import { PlayerState, type ReplayGainMode } from '../../../../types';
import { getReplayGainModeLabel } from '../../../../utils/appPlaybackHelpers';
import { setStatusMessage as setStatusMsg } from '../../../../stores/useStatusMessageStore';
import { setReplayGainMode } from '../../../../stores/usePlaybackStore';
import { useStableActionSurface } from '../../../../hooks/useStableCallbacks';
import { usePlaybackStore } from '../../../../stores/usePlaybackStore';
import { setIsPanelOpen, useAppViewStore } from '../../../../stores/useAppViewStore';
import { useAudioSettingsStore } from '../../../../stores/useAudioSettingsStore';
import { errorFields } from '../../../../utils/errorText';
import { isSamePlaybackSong } from '../../../../utils/appPlaybackGuards';

// src/components/app/playback/bridges/usePlaybackInteractionBridge.ts

type UsePlaybackInteractionBridgeParams = {
    audioRef: React.RefObject<HTMLAudioElement | null>;
    handleNextTrack: () => Promise<void> | void;
    pausePlayback: () => void;
    resumePlayback: () => Promise<void>;
};

// 连接播放按钮、面板触摸与私人FM操作。
export function usePlaybackInteractionBridge({
    audioRef,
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


        // The element is still playing while a pause fades out, so the check below would read it as
        // playing and pause again. A second press during the fade is a resume.
        if (playbackFade.isFadingOut()) {
            startPlaybackFromInteraction();
            return;
        }

        if (audioRef.current) {
            // 错误恢复/重试等待时节点已经paused，但显示的Pause仍须撤销当前起播意图。
            const live = usePlaybackStore.getState();
            if (live.isLoadingToPlay || live.playerState === PlayerState.PLAYING || (!audioRef.current.paused && !audioRef.current.ended)) {
                pausePlayback();
            } else {
                startPlaybackFromInteraction();
            }
        }
    }, [audioRef, audioSrc, pausePlayback, playerState, startPlaybackFromInteraction]);

    const toggleLoop = useCallback((event?: React.MouseEvent) => {
        event?.stopPropagation();
        handleToggleLoopMode(isFmMode);
    }, [handleToggleLoopMode, isFmMode]);

    const handleChangeReplayGainMode = useCallback((mode: ReplayGainMode) => {
        setReplayGainMode(mode);
        setStatusMsg({ type: 'info', text: getReplayGainModeLabel(mode) });
    }, [setReplayGainMode, setStatusMsg]);

    const handleContainerClick = useCallback(() => {
        if (isPanelOpen) {
            setIsPanelOpen(false);
        }
    }, [isPanelOpen, setIsPanelOpen]);

    const { t } = useTranslation();
    const disliking = useRef(false);
    const handleFmTrash = useCallback(async () => {
        // 没有「不喜欢」的 provider 不做任何事：按钮已经置灰，快捷键也不该只是悄悄切歌。
        if (!disliking.current && currentSong && isFmMode && omni.canDislikeSong(currentSong)) {
            disliking.current = true;
            // 不喜欢可能是账号写入。等回执时重复点按不重发，手动换歌后也不再多跳一首。
            const stillPlaying = () => {
                const state = usePlaybackStore.getState();
                return state.isFmMode && isSamePlaybackSong(currentSong, state.currentSong);
            };
            try {
                await omni.dislikeSong(currentSong);
            } catch (error) {
                console.warn('[Playback] 电台不喜欢提交失败', error);
                if (stillPlaying()) setStatusMsg({ type: 'error', text: t('home.dislikeRecommendationFailed') });
                return;
            } finally {
                disliking.current = false;
            }
            if (stillPlaying()) void handleNextTrack();
        }
    }, [currentSong, handleNextTrack, isFmMode, t]);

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
