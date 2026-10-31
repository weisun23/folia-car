import { describe, expect, it } from 'vitest';
import { buildPlayerViewFlags } from '@/components/app/presentation/buildPlayerViewFlags';

// test/unit/app/buildPlayerViewFlags.test.ts
// 只有普通音源可用时才允许播放控制。

type FlagInput = Parameters<typeof buildPlayerViewFlags>[0];

const input = (overrides: Partial<FlagInput> = {}): FlagInput => ({
    currentView: 'home',
    disableHomeDynamicBackground: false,
    hidePlayerProgressBar: false,
    hidePlayerTranslationSubtitle: false,
    hidePlayerRightPanelButton: false,

    audioSrc: null,
    duration: 0,
    ...overrides,
});

const canToggle = (overrides: Partial<FlagInput>) => buildPlayerViewFlags(input(overrides)).canToggleCurrentPlayback;

describe('canToggleCurrentPlayback', () => {
    it('is on for a web song with a source, and off with none', () => {
        expect(canToggle({ audioSrc: 'blob:song' })).toBe(true);
        expect(canToggle({ audioSrc: null })).toBe(false);
    });



});
