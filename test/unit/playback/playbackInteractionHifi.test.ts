// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SongResult } from '@/types';
import { PlayerState } from '@/types';

// test/unit/playback/playbackInteractionHifi.test.ts
// 验证车机播放按钮在HiFi和Web播放路由中仍能正确切换播放状态。

vi.hoisted(() => {
    const values = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
        removeItem: (key: string) => values.delete(key), clear: () => values.clear(),
    } });
});

const { usePlaybackInteractionBridge } = await import('@/components/app/playback/bridges/usePlaybackInteractionBridge');
const { hifiTransport } = await import('@/services/hifi/hifiPlayback');
const { usePlaybackStore } = await import('@/stores/usePlaybackStore');
const { useAppViewStore } = await import('@/stores/useAppViewStore');
const { currentTime } = await import('@/stores/motionSignals');

const song = { id: 'song-1', name: 'Song', isLocal: true, localRef: { songId: 'song-1' }, sourceRef: { kind: 'local', mediaId: 'song-1' } } as unknown as SongResult;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;

const mount = () => {
    const deck = { paused: true, ended: false, currentTime: 0 };
    const params: Parameters<typeof usePlaybackInteractionBridge>[0] = {
        audioRef: { current: deck as unknown as HTMLAudioElement },
        isTransitionAudible: () => false,
        handleNextTrack: vi.fn(),
        pausePlayback: vi.fn(),
        resumePlayback: vi.fn(async () => undefined),
    };
    let actions!: ReturnType<typeof usePlaybackInteractionBridge>;
    function Probe() {
        actions = usePlaybackInteractionBridge(params);
        return null;
    }
    root = createRoot(document.createElement('div'));
    act(() => root!.render(React.createElement(Probe)));
    return { deck, params, actions: () => actions };
};

beforeEach(() => {
    usePlaybackStore.setState({
         audioSrc: null, playbackRoute: 'hifi', currentSong: song,
        playerState: PlayerState.PLAYING, duration: 200,
    });
    useAppViewStore.setState({ view: 'player', isPanelOpen: false });
    currentTime.set(30);
});

afterEach(() => {
    act(() => root?.unmount());
    root = null;
    usePlaybackStore.setState({ playbackRoute: 'web' });
    vi.restoreAllMocks();
});

describe('playback interaction on the HiFi route', () => {
    it('toggles by mpv\'s state, not the silent deck\'s', () => {
        const host = mount();
        const isPaused = vi.spyOn(hifiTransport, 'isPaused').mockReturnValue(false);
        act(() => host.actions().togglePlay());
        expect(host.params.pausePlayback).toHaveBeenCalledTimes(1);
        expect(host.params.resumePlayback).not.toHaveBeenCalled();

        isPaused.mockReturnValue(true);
        act(() => host.actions().togglePlay());
        expect(host.params.resumePlayback).toHaveBeenCalledTimes(1);
    });

    it('toggles playback on the Web route', () => {
        usePlaybackStore.setState({ playbackRoute: 'web', audioSrc: 'blob:song' });
        const host = mount();
        act(() => host.actions().togglePlay());
        expect(host.params.resumePlayback).toHaveBeenCalledTimes(1);
    });
});
