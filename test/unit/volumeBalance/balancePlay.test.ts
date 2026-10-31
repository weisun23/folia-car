import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlaybackDeckChain } from '@/services/playbackDeckGraph';
import type { SongResult } from '@/types';

// test/unit/volumeBalance/balancePlay.test.ts
// Which play a song is in: a reload goes on, a cancelled blend hands the song back, a loop starts anew.

const state = vi.hoisted(() => ({
    writes: [] as Array<{ deck: string; db: number; sec: number }>,
    records: new Map<string, { file?: { loudness: number; peak?: number } }>(),
}));

vi.mock('@/utils/appPlaybackGuards', () => ({
    getPlaybackSongKey: (song: { id: string }) => song.id,
    getPlaybackSourceRef: (song: { id: string }) => ({ kind: 'online', providerId: 'x', mediaId: song.id }),
}));
vi.mock('@/services/playbackDeckGraph', () => ({
    rampGain: (_context: unknown, param: { deck: string }, linear: number, sec: number) => {
        state.writes.push({ deck: param.deck, db: Math.round(200 * Math.log10(linear)) / 10, sec });
    },
}));
vi.mock('@/services/playbackRecovery/representationRegistry', () => ({ getPlaybackAnalysisKey: (song: { id: string }) => song.id }));
vi.mock('@/services/volumeBalance/balanceRecords', () => ({
    getBalanceRecord: (song: { id: string }) => state.records.get(song.id) ?? null,
    loadBalanceRecord: async () => undefined,
    noteWholeReading: () => undefined,
    typicalGains: () => [],
}));

const { createBalancePlay } = await import('@/services/volumeBalance/balancePlay');

const deck = (name: string) => {
    const meter = { heard: 0, plays: 0, wraps: 0, live: null as number | null };
    const balanceMeter = {
        tick: () => undefined,
        heardSec: () => meter.heard,
        plays: () => meter.plays,
        wraps: () => meter.wraps,
        liveLoudness: () => meter.live,
        play: () => null,
    };
    return { meter, chain: { replayGain: { deck: name }, balanceMeter } as unknown as PlaybackDeckChain };
};
const X = { id: 'X', name: 'X' } as SongResult;
const Y = { id: 'Y', name: 'Y' } as SongResult;
/** Loudness that asks for `gainDb` against the -14 LUFS target. */
const asking = (gainDb: number) => ({ file: { loudness: -14 - gainDb, peak: 1 } });

describe('volume balance play', () => {
    beforeEach(() => {
        state.writes = [];
        state.records.clear();
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
    });

    const apply = (balance: ReturnType<typeof createBalancePlay>, song: SongResult, chain: PlaybackDeckChain) => (
        balance.apply({ song, info: undefined, chain, context: {} as AudioContext })
    );

    it('goes on through a reload of the source: the move it made is not undone (F1)', () => {
        const balance = createBalancePlay();
        const A = deck('A');
        apply(balance, X, A.chain);
        A.meter.heard = 4;
        state.records.set('X', asking(-8));
        apply(balance, X, A.chain);
        expect(state.writes.at(-1)).toEqual({ deck: 'A', db: -8, sec: 2 });
        state.writes = [];
        // The deck reloads the same song (a stream re-resolved): its meter starts again from zero.
        A.meter.plays += 1;
        A.meter.heard = 0;
        state.records.set('X', asking(-3));
        expect(apply(balance, X, A.chain)).toMatchObject({ gainDb: -8 });
        A.meter.heard = 3;
        expect(apply(balance, X, A.chain)).toMatchObject({ gainDb: -8 });
        expect(state.writes).toEqual([]);
    });

    it('starts each loop as a new play, on the best reading at the wrap (F3)', () => {
        const balance = createBalancePlay();
        const A = deck('A');
        apply(balance, X, A.chain);
        A.meter.heard = 40;
        state.records.set('X', asking(-3));
        apply(balance, X, A.chain);
        expect(state.writes).toHaveLength(1);
        // The loop comes round.
        A.meter.wraps += 1;
        A.meter.plays += 1;
        A.meter.heard = 0;
        apply(balance, X, A.chain);
        expect(state.writes.at(-1)).toEqual({ deck: 'A', db: -3, sec: 0.1 });
        A.meter.heard = 4;
        state.records.set('X', asking(-6));
        apply(balance, X, A.chain);
        expect(state.writes.at(-1)).toEqual({ deck: 'A', db: -6, sec: 2 });
    });
});
