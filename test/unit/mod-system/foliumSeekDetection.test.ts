// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Stores read localStorage at import time; see foliumUiRegistries.test.ts.
vi.hoisted(() => {
    const items = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: {
            getItem: (key: string) => items.get(key) ?? null,
            setItem: (key: string, value: string) => { items.set(key, String(value)); },
            removeItem: (key: string) => { items.delete(key); },
            clear: () => items.clear(),
            key: (index: number) => Array.from(items.keys())[index] ?? null,
            get length() { return items.size; },
        },
    });
});

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { SongResult, Theme } from '@/types';
import { PlayerState } from '@/types';
import { usePlaybackStore } from '@/stores/usePlaybackStore';
import { currentTime } from '@/stores/motionSignals';
import { useFoliumHostBridge } from '@/mods/runtime/hostBridge';
import { addFoliumEventHandler, removeFoliumEventHandlers } from '@/mods/folium/events';

// test/unit/mod-system/foliumSeekDetection.test.ts
// playback.seeked is inferred from position jumps (useFoliumHostBridge). It
// 必须在暂停恢复和普通切歌时保持安静，真实跳转时报告位置。

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const song = (id: number) => ({ id, name: `s${id}`, artists: [], album: { name: '' } }) as unknown as SongResult;

const Probe = () => {
    useFoliumHostBridge({} as Theme, false);
    return null;
};

let root: Root | null = null;
let now = 0;
const seeked = vi.fn();

const flushMicrotasks = () => act(async () => { await Promise.resolve(); });

beforeEach(async () => {
    now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    act(() => {
        usePlaybackStore.setState({ currentSong: song(1), playerState: PlayerState.PLAYING });
        currentTime.set(10);
    });
    seeked.mockClear();
    addFoliumEventHandler('mod-a', 'playback.seeked', seeked);
    root = createRoot(document.createElement('div'));
    await act(async () => { root!.render(React.createElement(Probe)); });
});

afterEach(() => {
    act(() => root?.unmount());
    root = null;
    removeFoliumEventHandlers('mod-a');
    vi.restoreAllMocks();
});

describe('playback.seeked detection', () => {
    it('reports a jump while playing', async () => {
        now += 100;
        currentTime.set(60);
        await flushMicrotasks();
        expect(seeked).toHaveBeenCalledWith({ position: 60 });
    });

    it('stays quiet when playback resumes after a long pause', async () => {
        act(() => usePlaybackStore.setState({ playerState: PlayerState.PAUSED }));
        now += 10_000;
        act(() => usePlaybackStore.setState({ playerState: PlayerState.PLAYING }));
        now += 250;
        currentTime.set(10.25);
        await flushMicrotasks();
        expect(seeked).not.toHaveBeenCalled();
    });

    it('stays quiet when a new track resets the position, in either order', async () => {
        now += 100;
        act(() => {
            currentTime.set(0);
            usePlaybackStore.setState({ currentSong: song(2) });
        });
        await flushMicrotasks();
        now += 30_000;
        currentTime.set(30);
        await flushMicrotasks();
        seeked.mockClear();
        now += 100;
        act(() => {
            usePlaybackStore.setState({ currentSong: song(3) });
            currentTime.set(0);
        });
        await flushMicrotasks();
        expect(seeked).not.toHaveBeenCalled();
    });




});
