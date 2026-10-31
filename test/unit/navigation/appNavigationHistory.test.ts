import { afterEach, describe, expect, it } from 'vitest';
import {
    resolveStartupView,
    resolvePlayerCapsuleNavigationTarget,
    shouldNavigatePlayerBackThroughHistory,
    shouldReplacePlayerNavigation,
    type NavigationHistoryState,
} from '@/hooks/useAppNavigation';
import i18n from '@/i18n/config';
import { usePlaybackStore } from '@/stores/usePlaybackStore';
import { useStatusMessageStore } from '@/stores/useStatusMessageStore';

// test/unit/navigation/appNavigationHistory.test.ts
// Guards player-back behavior so collection pages are popped instead of duplicated.

const state = (
    view: NavigationHistoryState['view'],
    appHistoryIndex: number,
): NavigationHistoryState => ({
    view,
    appHistoryIndex,
    search: null,
    collection: null,
});

afterEach(() => {
    usePlaybackStore.setState({ isFmMode: false });
    useStatusMessageStore.setState({ message: null });
});

describe('player navigation history', () => {
    it('returns through browser history when the player was opened from an app page', () => {
        expect(shouldNavigatePlayerBackThroughHistory(state('player', 2))).toBe(true);
    });

    it('uses the direct-home fallback for a player startup entry', () => {
        expect(shouldNavigatePlayerBackThroughHistory(state('player', 0))).toBe(false);
    });

    it('does not treat a home entry as player back navigation', () => {
        expect(shouldNavigatePlayerBackThroughHistory(state('home', 2))).toBe(false);
    });

    it('replaces the current entry when navigating to an already active player', () => {
        expect(shouldReplacePlayerNavigation(state('player', 2))).toBe(true);
    });

    it('pushes a new entry when opening the player from home', () => {
        expect(shouldReplacePlayerNavigation(state('home', 2))).toBe(false);
    });
});

describe('player capsule navigation', () => {
    it('显式入口打开播放器，包括留在原处的偏好', () => {
        for (const view of ['home', 'player'] as const) {
            for (const entry of ['player', 'stay'] as const) expect(resolvePlayerCapsuleNavigationTarget(view, entry, false)).toBe('player');
        }
    });
});

describe('startup view resolution', () => {
    it('仅随启动偏好进入首页或播放器，空队列和 FM 均可启动', () => {
        for (const entry of ['player', 'stay'] as const) {
            for (const isFmMode of [false, true]) {
                expect(resolveStartupView({ openPlayerOnLaunch: true, playbackEntryView: entry, isFmMode, queueLength: 0 })).toBe('player');
                expect(resolveStartupView({ openPlayerOnLaunch: false, playbackEntryView: entry, isFmMode, queueLength: 3 })).toBe('home');
            }
        }
    });
});
