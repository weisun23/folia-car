import { useCallback, useEffect, useRef } from 'react';
import type { MutableRefObject } from 'react';
import { bindAndroidAudioDeck } from '../../../../android/playbackBridge';
import { isAndroidCar } from '../../../../android/nativeBridge';
import { PlayerState } from '../../../../types';
import type { PlaybackRecoveryTarget } from '../../../../types/playbackRecovery';
import { usePlaybackStore } from '../../../../stores/usePlaybackStore';
import { connectPlaybackDeck, type PlaybackDeckChain } from '../../../../services/playbackDeckGraph';
import { onPlayWrapped } from '../../../../services/volumeBalance/balanceMeter';
import { learnPlayedSong } from '../../../../services/volumeBalance/balanceRecords';
import { getPlaybackSongKey } from '../../../../utils/appPlaybackGuards';
import { askedSongKeyRef } from '../currentSong';

// 单路普通播放的元素绑定、响度计量与转码恢复；Android 仍交给 Native Media3。
export function usePlaybackDeck(audioRef: MutableRefObject<HTMLAudioElement | null>, audioContextRef: MutableRefObject<AudioContext | null>) {
    const chainRef = useRef<PlaybackDeckChain | null>(null);
    const chainElementRef = useRef<HTMLAudioElement | null>(null);
    const connectionRef = useRef<{ context: AudioContext; output: AudioNode } | null>(null);
    const songRef = useRef(usePlaybackStore.getState().currentSong);
    songRef.current = usePlaybackStore(state => state.currentSong);
    const playerState = usePlaybackStore(state => state.playerState);
    const replayGainMode = usePlaybackStore(state => state.replayGainMode);
    const harvest = useCallback(() => {
        const element = audioRef.current;
        if (element && songRef.current && usePlaybackStore.getState().replayGainMode === 'auto') {
            learnPlayedSong(songRef.current, chainRef.current?.balanceMeter.play() ?? null, element);
        }
    }, [audioRef]);
    const connectSource = useCallback((context: AudioContext, output: AudioNode) => {
        const element = audioRef.current;
        if (!element) return false;
        connectionRef.current = { context, output };
        if (!chainRef.current || chainElementRef.current !== element) {
            chainElementRef.current?.removeEventListener('ended', harvest);
            chainRef.current?.source.disconnect();
            chainRef.current?.replayGain.disconnect();
            chainRef.current = connectPlaybackDeck(context, element, output);
            chainElementRef.current = element;
            element.addEventListener('ended', harvest);
        }
        return true;
    }, [audioRef, harvest]);
    const registerAudio = useCallback((element: HTMLAudioElement | null) => {
        const previous = audioRef.current;
        if (previous !== element) previous?.removeEventListener('ended', harvest);
        bindAndroidAudioDeck(element, 'A');
        audioRef.current = element;
        const connection = connectionRef.current;
        if (element && connection) {
            // 元素正常保持稳定；真正替换 DOM 时仍复用输出链，不能继续把声音接在旧元素上。
            if (chainElementRef.current !== element) {
                console.warn('[Playback] 播放元素已更换，重新连接当前音源');
                connectSource(connection.context, connection.output);
            } else if (previous !== element) {
                element.addEventListener('ended', harvest);
            }
        }
    }, [audioRef, connectSource, harvest]);
    const getActiveChain = useCallback(() => chainRef.current, []);
    const getRecoveryTarget = useCallback((element: HTMLAudioElement): PlaybackRecoveryTarget | null => {
        if (element !== audioRef.current) return null;
        const state = usePlaybackStore.getState();
        const song = songRef.current;
        const source = element.currentSrc || element.getAttribute('src');
        // store 切歌早于 React 提交时，旧元素错误不能被误认为新歌的错误。
        if (!song || !state.currentSong || getPlaybackSongKey(song) !== getPlaybackSongKey(state.currentSong) || askedSongKeyRef.current !== getPlaybackSongKey(song) || state.audioSrc !== source) return null;
        return { deck: 'A', role: 'active', song, source };
    }, [audioRef]);
    const replaceRecoverySource = useCallback((element: HTMLAudioElement, failedSource: string, nextSource: string) => {
        const target = getRecoveryTarget(element);
        if (!target || target.source !== failedSource) return false;
        usePlaybackStore.getState().setAudioSrc(nextSource);
        return true;
    }, [getRecoveryTarget]);
    useEffect(() => {
        if (isAndroidCar() || replayGainMode !== 'auto' || playerState !== PlayerState.PLAYING) return undefined;
        const timer = setInterval(() => {
            const context = audioContextRef.current;
            if (context) chainRef.current?.balanceMeter.tick(context.currentTime);
        }, 25);
        return () => clearInterval(timer);
    }, [audioContextRef, playerState, replayGainMode]);
    useEffect(() => onPlayWrapped((meter, ended) => {
        if (meter === chainRef.current?.balanceMeter && songRef.current && audioRef.current && usePlaybackStore.getState().replayGainMode === 'auto') {
            learnPlayedSong(songRef.current, ended, audioRef.current);
        }
    }), [audioRef]);
    return { registerAudio, connectSource, getActiveChain, getRecoveryTarget, replaceRecoverySource };
}
