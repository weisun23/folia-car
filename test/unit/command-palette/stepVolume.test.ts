// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Stores read localStorage at import time; see audioSettingsSetters.test.ts.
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

import { buildPlaybackCommandContext, type PlaybackCommandContextDeps } from '@/components/app/command-palette-context/buildAppOwnedCommandContext';
import { useAudioSettingsStore } from '@/stores/useAudioSettingsStore';

// test/unit/command-palette/stepVolume.test.ts
// Volume up and down from the palette or a global shortcut: each step starts from the store's value
// at the press, stays within 0–1 on a whole percent, and turning it up unmutes.

const stepVolume = (delta: number) => buildPlaybackCommandContext({} as PlaybackCommandContextDeps).stepVolume(delta);

describe('stepVolume', () => {
    beforeEach(() => {
        useAudioSettingsStore.setState({ volume: 0.5, isMuted: false });
    });

    it('starts each step where the last one ended, even from one built context', () => {
        const context = buildPlaybackCommandContext({} as PlaybackCommandContextDeps);
        context.stepVolume(0.05);
        context.stepVolume(0.05);
        expect(useAudioSettingsStore.getState().volume).toBe(0.6);
    });

    it('stays within 0 and 1 on a whole percent', () => {
        useAudioSettingsStore.setState({ volume: 0.98 });
        stepVolume(0.05);
        expect(useAudioSettingsStore.getState().volume).toBe(1);

        useAudioSettingsStore.setState({ volume: 0.03 });
        stepVolume(-0.05);
        expect(useAudioSettingsStore.getState().volume).toBe(0);

        useAudioSettingsStore.setState({ volume: 0.1 });
        stepVolume(0.05);
        expect(useAudioSettingsStore.getState().volume).toBe(0.15);
    });

    it.each([
        [0.5, 0.05, 0.55, false],
        [0.5, -0.05, 0.45, false],
        [0.05, -0.05, 0, true],
    ] as const)('静音时从 %s 调整 %s，订阅方只收到最终音量 %s 和静音状态 %s', (start, delta, volume, isMuted) => {
        useAudioSettingsStore.setState({ volume: start, isMuted: true });
        const changed = vi.fn();
        const unsubscribe = useAudioSettingsStore.subscribe(changed);
        try {
            stepVolume(delta);
        } finally {
            unsubscribe();
        }
        expect(changed).toHaveBeenCalledTimes(1);
        expect(useAudioSettingsStore.getState()).toMatchObject({ volume, isMuted });
    });
});
