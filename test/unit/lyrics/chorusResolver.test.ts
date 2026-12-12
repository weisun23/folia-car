import { describe, expect, it, vi } from 'vitest';
import { resolveProviderLyricsChorus } from '@/utils/lyrics/chorusResolver';
import { applyChorusRangesByTime, findSourceChorusStart } from '@/utils/lyrics/chorusEffects';
import type { LyricData } from '@/types';

// test/unit/lyrics/chorusResolver.test.ts

const lyrics = () => ({
    lines: [
        { fullText: '主歌', startTime: 1, endTime: 2, words: [] },
        { fullText: '副歌', startTime: 10, endTime: 12, words: [] },
        { fullText: '副歌', startTime: 20, endTime: 22, words: [] },
    ],
    isWordByWord: false,
});

describe('resolveProviderLyricsChorus', () => {
    it('uses provider-native ranges when available', async () => {
        const result = await resolveProviderLyricsChorus({
            lyrics: lyrics(),
            isPureMusic: false,
        }, {
            providerId: 'kugou',
            songId: 'hash',
            fetchChorusRanges: async () => [{ startTime: 9, endTime: 13 }],
        });

        expect(result.mode).toBe('native');
        expect(result.result.lyrics?.lines[1].isChorus).toBe(true);
        expect(result.result.lyrics?.lines[1].chorusOrigin).toBe('source');
        expect(findSourceChorusStart(result.result.lyrics)).toBe(10);
        expect(result.result.lyrics?.lines[2].isChorus).toBeUndefined();
        expect(result.result.chorusRanges).toEqual([{ startTime: 9, endTime: 13 }]);
    });

    it('falls back to repeated text when native ranges are empty', async () => {
        const result = await resolveProviderLyricsChorus({
            lyrics: lyrics(),
            mainText: '[00:10.00]副歌\n[00:20.00]副歌\n[00:30.00]主歌',
            isPureMusic: false,
        }, {
            providerId: 'kugou',
            songId: 'hash-empty',
            fetchChorusRanges: async () => [],
        });

        expect(result.mode).toBe('text');
        expect(result.result.lyrics?.lines[1].isChorus).toBe(true);
        expect(result.result.lyrics?.lines[2].isChorus).toBe(true);
        expect(result.result.lyrics?.lines[2].chorusOrigin).toBe('text');
        expect(findSourceChorusStart(result.result.lyrics)).toBeNull();
    });

    it('保留歌词来源自行标注的副歌，已有标注时不再探测区间', async () => {
        const data: LyricData = lyrics();
        data.lines[2] = { ...data.lines[2], isChorus: true, chorusOrigin: 'source' };
        const fetchChorusRanges = vi.fn(async () => [{ startTime: 10, endTime: 12 }]);
        const resolved = await resolveProviderLyricsChorus({ lyrics: data, isPureMusic: false }, {
            providerId: 'kugou', songId: 'ttml', fetchChorusRanges,
        });
        expect(fetchChorusRanges).not.toHaveBeenCalled();
        expect(resolved.result.lyrics).toBe(data);
        expect(findSourceChorusStart(resolved.result.lyrics)).toBe(20);
    });

    it('无交集或异常区间不改变旧动画，旧标记及遗留区间不能变成刻度', async () => {
        const data: LyricData = lyrics();
        data.lines[1] = { ...data.lines[1], isChorus: true, chorusEffect: 'beams' };
        data.sourceChorusRanges = [{ startTime: 10, endTime: 11 }];
        const chorusRanges = [{ startTime: 45, endTime: 50 }, { startTime: 11, endTime: 10 }, { startTime: 1, endTime: Infinity }];
        const resolved = await resolveProviderLyricsChorus({ lyrics: data, chorusRanges, isPureMusic: false }, {
            providerId: 'kugou', songId: 'old',
        });
        expect(resolved.mode).toBe('existing');
        expect(resolved.result.lyrics).toBe(data);
        expect(findSourceChorusStart(resolved.result.lyrics)).toBeNull();
    });

    it('首个区间落在歌词行中途时使用精确起点，忽略前面的推测和后续副歌', () => {
        const ranges = [{ startTime: 11.7, endTime: 12 }, { startTime: 20, endTime: 21 }];
        const data = applyChorusRangesByTime(lyrics(), ranges);
        data.lines[0] = { ...data.lines[0], isChorus: true, chorusOrigin: 'text' };
        expect(findSourceChorusStart(data)).toBe(11.7);
        expect(findSourceChorusStart(null)).toBeNull();
    });

    it('warns and falls back when the provider request fails', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const result = await resolveProviderLyricsChorus({
            lyrics: lyrics(),
            mainText: '[00:10.00]副歌\n[00:20.00]副歌',
            isPureMusic: false,
        }, {
            providerId: 'netease',
            songId: 1,
            fetchChorusRanges: async () => { throw new Error('offline'); },
        });

        expect(result.mode).toBe('text');
        expect(warn).toHaveBeenCalled();
        warn.mockRestore();
    });

    it('leaves empty provider results untouched without probing chorus capabilities', async () => {
        const fetchChorusRanges = vi.fn(async () => [{ startTime: 1, endTime: 2 }]);
        const providerResult = { lyrics: null, isPureMusic: true, chorusRanges: [] };

        const result = await resolveProviderLyricsChorus(providerResult, {
            providerId: 'netease',
            songId: 2,
            fetchChorusRanges,
        });

        expect(result).toEqual({ result: providerResult, mode: 'none' });
        expect(fetchChorusRanges).not.toHaveBeenCalled();
    });
});
