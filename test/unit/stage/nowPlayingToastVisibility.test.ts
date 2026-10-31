import { describe, expect, it, vi } from 'vitest';
import { shouldShowNowPlayingToast } from '../../../src/components/app/overlays/now-playing-toast/nowPlayingToastVisibility';

// test/unit/stage/nowPlayingToastVisibility.test.ts

describe('now playing toast visibility', () => {
    it.each(['player'] as const)('shows on %s without the home opt-in', view => {
        expect(shouldShowNowPlayingToast({ mode: 'auto', view, showOnHome: false })).toBe(true);
    });

    it('keeps home opt-in and never mode semantics', () => {
        expect(shouldShowNowPlayingToast({ mode: 'auto', view: 'home', showOnHome: false })).toBe(false);
        expect(shouldShowNowPlayingToast({ mode: 'always', view: 'home', showOnHome: true })).toBe(true);
        expect(shouldShowNowPlayingToast({ mode: 'never', view: 'player', showOnHome: true })).toBe(false);
    });


});
