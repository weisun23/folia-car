import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LyricData } from '@/types';
import { readCachedLibraryLyrics } from '@/components/modal/lyric-filter/cachedLibraryLyrics';

// 导出功能退役后，歌词过滤仍按播放的来源选择读取缓存，且不改动用户数据。
const cache = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock('@/services/repositories/cacheRepository', () => ({ readCacheEntriesByKey: cache.read }));
const lyrics = (text: string): LyricData => ({ lines: [{ startTime: 1, endTime: 3, fullText: text, words: [] }] });
beforeEach(() => { cache.read.mockReset(); });

describe('cached lyrics for the library filter', () => {
    it('prefers current cache keys and the listener imported selection, while keeping old sidecar names readable', async () => {
        cache.read.mockResolvedValue([
            { key: 'lyric_42', data: lyrics('legacy') },
            { key: 'lyric_online:netease:42', data: lyrics('current') },
            { key: 'lyric_online:netease:42_state', data: { lyricsSource: 'imported', importedLyrics: lyrics('imported') } },
            { key: 'lyric_online:netease:42_meta', data: { title: 'Saved name' } },
        ]);
        expect(await readCachedLibraryLyrics()).toEqual([{ key: 'online:netease:42', title: 'Saved name', lines: ['imported'] }]);
    });

    it('keeps legacy lyrics but ignores a legacy override that playback no longer reads', async () => {
        cache.read.mockResolvedValue([
            { key: 'lyric_cloud_42', data: lyrics('legacy') },
            { key: 'lyric_cloud_42_state', data: { lyricsSource: 'online', hasOnlineOverride: true, onlineOverrideLyrics: null } },
        ]);
        expect(await readCachedLibraryLyrics()).toEqual([{ key: 'online:netease:42', title: null, lines: ['legacy'] }]);
    });

    it('omits instrumental verdicts, empty rows and names without lyrics', async () => {
        cache.read.mockResolvedValue([
            { key: 'lyric_online:qq:instrumental', data: lyrics('anything') },
            { key: 'lyric_online:qq:instrumental_state', data: { lyricsSource: 'online', matchedIsPureMusic: true } },
            { key: 'lyric_online:qq:empty', data: lyrics('') },
            { key: 'lyric_online:qq:meta_meta', data: { title: 'Only a title' } },
        ]);
        expect(await readCachedLibraryLyrics()).toEqual([]);
    });

    it('propagates a failed read so the existing UI can report it', async () => {
        const error = new Error('cache read failed');
        cache.read.mockRejectedValue(error);
        await expect(readCachedLibraryLyrics()).rejects.toThrow('cache read failed');
    });
});
