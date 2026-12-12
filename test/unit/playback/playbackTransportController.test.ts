// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePlaybackTransportController } from '@/components/app/playback/bridges/usePlaybackTransportController';
import { usePlaybackInteractionBridge } from '@/components/app/playback/bridges/usePlaybackInteractionBridge';
import { onlineFailureOf } from '@/services/onlineMusic/failure/onlineFailureCase';
import type { OnlineFailureCaseId, OnlineFailureDetail } from '@/types/onlineMusic';
import { startLoadingToPlay, usePlaybackStore } from '@/stores/usePlaybackStore';
import { useAudioSettingsStore } from '@/stores/useAudioSettingsStore';
import { shownLoopMode } from '@/utils/playbackNeighbors';
import { useStatusMessageStore } from '@/stores/useStatusMessageStore';
import { omni } from '@/services/onlineMusic/omni';
import { PlayerState } from '@/types';

// test/unit/playback/playbackTransportController.test.ts
const failureOf = (caseId: OnlineFailureCaseId, detail: OnlineFailureDetail = {}) => (
    onlineFailureOf({ operation: 'audio', providerId: 'qq' }, { detail: { case: caseId, ...detail } })
);
vi.hoisted(() => {
    const values = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
        removeItem: (key: string) => values.delete(key), clear: () => values.clear(),
    } });
});
vi.mock('react-i18next', async importOriginal => ({
    ...await importOriginal<typeof import('react-i18next')>(),
    useTranslation: () => ({ t: (key: string) => key }),
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
beforeEach(() => {
    usePlaybackStore.setState({ audioSrc: 'fixture.mp3', playerState: PlayerState.PAUSED, isLoadingToPlay: false, isFmMode: false });
    useAudioSettingsStore.setState({ loopMode: 'off' });
    useStatusMessageStore.setState({ message: null });
});
afterEach(() => {
    act(() => root?.unmount());
    root = null;
});
function deferred() {
    let resolve!: () => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<void>((done, fail) => { resolve = done; reject = fail; });
    return { promise, resolve, reject };
}
function mount({ contextResume, audioPlay, refreshSource = false }: {
    contextResume?: Promise<void>; audioPlay?: Promise<void>; refreshSource?: boolean;
} = {}) {
    const audio = {
        currentSrc: 'fixture.mp3', currentTime: 0, paused: true, ended: false,
        play: vi.fn(() => audioPlay ?? Promise.resolve()), pause: vi.fn(),
    };
    const recover = vi.fn<Parameters<typeof usePlaybackTransportController>[0]['recoverOnlinePlaybackSource']>(async () => ({ recovered: false }));
    const params: Parameters<typeof usePlaybackTransportController>[0] = {

        audioRef: { current: audio as unknown as HTMLAudioElement },
        audioContextRef: { current: {
            state: contextResume ? 'suspended' : 'running', resume: () => contextResume,
        } as unknown as AudioContext },

        setupAudioAnalyzer: vi.fn(), syncOutputGain: vi.fn(), getTargetPlaybackVolume: () => 1,
        shouldRefreshCurrentOnlineAudioSource: () => refreshSource, recoverOnlinePlaybackSource: recover,

    };
    let actions!: ReturnType<typeof usePlaybackTransportController>;
    let interaction!: ReturnType<typeof usePlaybackInteractionBridge>;
    const handleNextTrack = vi.fn();
    function Probe() {
        actions = usePlaybackTransportController(params);
        interaction = usePlaybackInteractionBridge({ audioRef: params.audioRef, handleNextTrack, ...actions });
        return null;
    }
    root = createRoot(document.createElement('div'));
    act(() => root!.render(React.createElement(Probe)));
    return { audio, recover, params, handleNextTrack, actions: () => actions, interaction: () => interaction };
}
it('电台不喜欢等待期间只提交一次，失败明确提示并保留当前歌曲', async () => {
    const pending = deferred();
    const dislike = vi.spyOn(omni, 'dislikeSong').mockImplementation(() => pending.promise.then(() => ({ removed: true })));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const song = { id: 11, name: '示例', artists: [], album: { id: '', name: '' }, durationMs: 1200,
        sourceRef: { kind: 'online' as const, providerId: 'qq', mediaId: 'sample' } };
    usePlaybackStore.setState({ isFmMode: true, currentSong: song });
    const host = mount();
    try {
        const first = host.interaction().handleFmTrash();
        await host.interaction().handleFmTrash();
        expect(dislike).toHaveBeenCalledTimes(1);
        pending.reject(new Error('rejected'));
        await first;
        expect(host.handleNextTrack).not.toHaveBeenCalled();
        expect(useStatusMessageStore.getState().message).toMatchObject({ type: 'error', text: 'home.dislikeRecommendationFailed' });
        dislike.mockResolvedValue({ removed: true });
        await host.interaction().handleFmTrash();
        expect(host.handleNextTrack).toHaveBeenCalledTimes(1);
    } finally {
        dislike.mockRestore();
        warn.mockRestore();
        act(() => usePlaybackStore.setState({ currentSong: null }));
    }
});
it('进入私人 FM 不改写列表循环偏好，手动按键仅在单曲循环与关闭之间切换', () => {
    useAudioSettingsStore.getState().handleSetLoopMode('all');
    const host = mount();
    const shown = () => shownLoopMode(useAudioSettingsStore.getState().loopMode, usePlaybackStore.getState().isFmMode);
    expect(shown()).toBe('all');
    act(() => usePlaybackStore.getState().setIsFmMode(true));
    expect(shown()).toBe('off');
    expect(useAudioSettingsStore.getState().loopMode).toBe('all');
    expect(localStorage.getItem('player_loop_mode')).toBe('all');

    for (const expected of ['one', 'off', 'one', 'off']) {
        act(() => host.interaction().toggleLoop());
        expect(shown()).toBe(expected);
        expect(useAudioSettingsStore.getState().loopMode).toBe(expected);
        expect(localStorage.getItem('player_loop_mode')).toBe(expected);
    }

    act(() => usePlaybackStore.getState().setIsFmMode(false));
    act(() => host.interaction().toggleLoop());
    expect(useAudioSettingsStore.getState().loopMode).toBe('all');
});

describe('transport pause during pending resume', () => {
    it.each([
        ['Retry等待起播', PlayerState.IDLE, true, true, true],
        ['自动恢复等待取源', PlayerState.PLAYING, false, true, true],
        ['正常播放', PlayerState.PLAYING, false, false, true],
        ['正常暂停', PlayerState.PAUSED, false, true, false],
    ] as const)('%s时按钮执行当前显示的播放/暂停动作', async (_label, playerState, loading, paused, shouldPause) => {
        const host = mount();
        await act(async () => {
            host.audio.paused = paused;
            if (loading) startLoadingToPlay(); else usePlaybackStore.getState().setPlayerState(playerState);
            host.interaction().togglePlay();
        });
        expect(host.audio.pause).toHaveBeenCalledTimes(shouldPause ? 1 : 0);
        expect(host.audio.play).toHaveBeenCalledTimes(shouldPause ? 0 : 1);
        expect(usePlaybackStore.getState().playerState).toBe(shouldPause ? PlayerState.PAUSED : PlayerState.PLAYING);
        expect(usePlaybackStore.getState().isLoadingToPlay).toBe(false);
    });
    it('does not start audio when a pause interrupts AudioContext.resume', async () => {
        const context = deferred();
        const host = mount({ contextResume: context.promise });
        let pending!: Promise<void>;
        act(() => { pending = host.actions().resumePlayback(); host.actions().pausePlayback(); });
        await act(async () => { context.resolve(); await pending; });
        expect(host.audio.play).not.toHaveBeenCalled();
        expect(usePlaybackStore.getState().playerState).toBe(PlayerState.PAUSED);
    });
    it('does not publish PLAYING when an old audio.play resolves after pause', async () => {
        const playback = deferred();
        const host = mount({ audioPlay: playback.promise });
        let pending!: Promise<void>;
        act(() => { pending = host.actions().resumePlayback(); host.actions().pausePlayback(); });
        await act(async () => { playback.resolve(); await pending; });
        expect(usePlaybackStore.getState().playerState).toBe(PlayerState.PAUSED);
    });
    it('does not try to recover an obsolete play failure after pause', async () => {
        const playback = deferred();
        const host = mount({ audioPlay: playback.promise });
        let pending!: Promise<void>;
        act(() => { pending = host.actions().resumePlayback(); host.actions().pausePlayback(); });
        await act(async () => { playback.reject(new DOMException('Play interrupted', 'AbortError')); await pending; });
        expect(host.recover).not.toHaveBeenCalled();
        expect(usePlaybackStore.getState().playerState).toBe(PlayerState.PAUSED);
    });
    it('allows a later resume without an obsolete rejection undoing it', async () => {
        const previousPlayback = deferred();
        const host = mount();
        host.audio.play.mockImplementationOnce(() => previousPlayback.promise);
        let previousResume!: Promise<void>;
        act(() => { previousResume = host.actions().resumePlayback(); host.actions().pausePlayback(); });
        await act(async () => { await host.actions().resumePlayback(); });
        expect(host.audio.play).toHaveBeenCalledTimes(2);
        expect(usePlaybackStore.getState().playerState).toBe(PlayerState.PLAYING);
        await act(async () => {
            previousPlayback.reject(new DOMException('Earlier play interrupted', 'AbortError'));
            await previousResume;
        });
        expect(host.recover).not.toHaveBeenCalled();
        expect(usePlaybackStore.getState().playerState).toBe(PlayerState.PLAYING);
    });
    it.each([false, true])('evaluates pending refresh autoplay using the latest intent (resume again: %s)', async (resumeAgain) => {
        const source = deferred();
        const host = mount({ refreshSource: true });
        let shouldAutoplay!: () => boolean;
        host.recover.mockImplementationOnce(async options => {
            shouldAutoplay = options.shouldAutoplay!;
            await source.promise;
            return { recovered: true };
        });
        let pending!: Promise<void>;
        act(() => { pending = host.actions().resumePlayback(); host.actions().pausePlayback(); });
        expect(shouldAutoplay()).toBe(false);
        if (resumeAgain) await act(async () => { await host.actions().resumePlayback(); });
        expect(shouldAutoplay()).toBe(resumeAgain);
        await act(async () => { source.resolve(); await pending; });
        expect(usePlaybackStore.getState().playerState).toBe(resumeAgain ? PlayerState.PLAYING : PlayerState.PAUSED);
    });
});
describe('transport failure reasons', () => {
    it('falls back to the old URL and plays when the TTL refresh fails', async () => {
        const host = mount({ refreshSource: true });
        host.recover.mockResolvedValueOnce({ recovered: false, failure: failureOf('retry-later', { retryAfterMs: 25_000 }) });
        await act(async () => { await host.actions().resumePlayback(); });
        expect(host.recover).toHaveBeenCalledTimes(1);
        expect(host.audio.play).toHaveBeenCalledTimes(1);
        expect(usePlaybackStore.getState().playerState).toBe(PlayerState.PLAYING);
        expect(useStatusMessageStore.getState().message).toBeNull();
    });
    it('names the recovery failure when play and the refresh both fail', async () => {
        const playError = new Error('MEDIA_ELEMENT_ERROR: Format error');
        const host = mount({ audioPlay: Promise.reject(playError) });
        host.recover.mockResolvedValueOnce({ recovered: false, failure: failureOf('sign-in-needed') });
        await act(async () => { await expect(host.actions().resumePlayback()).rejects.toBe(playError); });
        expect(useStatusMessageStore.getState().message).toMatchObject({ type: 'error', text: 'failure.signInNeeded', providerId: 'qq' });
        expect(usePlaybackStore.getState().playerState).toBe(PlayerState.PAUSED);
    });
    it('names a failed TTL refresh when the fallback play then fails without a further reason', async () => {
        const playError = new Error('MEDIA_ELEMENT_ERROR: Format error');
        const host = mount({ refreshSource: true, audioPlay: Promise.reject(playError) });
        host.recover
            .mockResolvedValueOnce({ recovered: false, failure: failureOf('unreachable') })
            .mockResolvedValueOnce({ recovered: false });
        await act(async () => { await expect(host.actions().resumePlayback()).rejects.toBe(playError); });
        expect(useStatusMessageStore.getState().message).toMatchObject({ type: 'error', text: 'failure.unreachable', note: 'failure.noteCheckNetwork' });
    });
    it('keeps the generic message when no failure reason is known', async () => {
        const playError = new Error('MEDIA_ELEMENT_ERROR: Format error');
        const host = mount({ audioPlay: Promise.reject(playError) });
        await act(async () => { await expect(host.actions().resumePlayback()).rejects.toBe(playError); });
        expect(useStatusMessageStore.getState().message).toEqual({ type: 'error', text: 'status.playbackError' });
        expect(usePlaybackStore.getState().playerState).toBe(PlayerState.PAUSED);
    });
    // A toast that stays (the countdown to the next song) is not covered by the transport's message.
    it('keeps a countdown toast when play on the failed deck is rejected again, also where the recovery failed', async () => {
        const countdown = { type: 'error' as const, text: 'failure.noAudio', persistent: true, countdown: { text: 'failure.skipCountdown', seconds: 5, totalMs: 5000 } };
        useStatusMessageStore.setState({ message: countdown });
        const playError = new DOMException('The element has no supported sources.', 'NotSupportedError');
        const host = mount({ audioPlay: Promise.reject(playError) });
        host.recover.mockResolvedValueOnce({ recovered: false, failure: failureOf('unreachable') });
        await act(async () => { await expect(host.actions().resumePlayback()).rejects.toBe(playError); });
        expect(host.recover).toHaveBeenCalledOnce();
        expect(useStatusMessageStore.getState().message).toBe(countdown);
        expect(usePlaybackStore.getState().playerState).toBe(PlayerState.PAUSED);
    });
    it('still asks for a click when autoplay is blocked', async () => {
        const host = mount({ audioPlay: Promise.reject(new DOMException('Autoplay blocked', 'NotAllowedError')) });
        host.recover.mockResolvedValueOnce({ recovered: false, failure: failureOf('unknown') });
        await act(async () => { await host.actions().resumePlayback(); });
        expect(useStatusMessageStore.getState().message).toEqual({ type: 'info', text: 'status.clickToPlay' });
        expect(usePlaybackStore.getState().playerState).toBe(PlayerState.PAUSED);
    });
    it('stops once the recovery restored the source', async () => {
        const host = mount({ audioPlay: Promise.reject(new Error('play failed')) });
        host.recover.mockResolvedValueOnce({ recovered: true });
        await act(async () => { await host.actions().resumePlayback(); });
        expect(useStatusMessageStore.getState().message).toBeNull();
    });
    it('stops once the song moved on while its address was asked for', async () => {
        const host = mount({ audioPlay: Promise.reject(new Error('play failed')) });
        host.recover.mockResolvedValueOnce({ recovered: false, stale: true });
        await act(async () => { await host.actions().resumePlayback(); });
        expect(useStatusMessageStore.getState().message).toBeNull();
    });
});
