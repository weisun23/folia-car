import type { LyricData, OnlineLyricsState } from '../../../types';
import { readCacheEntriesByKey } from '../../../services/repositories/cacheRepository';
import { resolveOnlineLyrics, resolveOnlineLyricsPureMusic } from '../../../utils/onlineLyricsState';
import { migrateLyricDataRenderHints } from '../../../utils/lyrics/renderHints';
import { isInterludeLine } from '../../../utils/lyrics/parserCore';
import type { LibrarySong } from './lyricLibraryScan';

// 歌词过滤预览读取听过的歌；沿用缓存迁移与播放来源决策，独立于已移除的歌词导出。
interface CachedSong {
    key: string;
    title?: string;
    lyrics?: LyricData;
    state?: OnlineLyricsState;
}

/** 兼容旧网易云缓存键，合并时仍由带平台前缀的当前缓存覆盖。 */
const songKeyOf = (body: string): string | null => {
    if (/^online:[^:]+:.+$/.test(body)) return body;
    const legacy = body.match(/^(?:cloud_)?(\d+)$/);
    return legacy ? `online:netease:${legacy[1]}` : null;
};

/** 读取实际可显示的缓存歌词，不把纯音乐或间奏占位行算进过滤统计。 */
export const readCachedLibraryLyrics = async (): Promise<LibrarySong[]> => {
    const entries = await readCacheEntriesByKey<unknown>(key => key.startsWith('lyric_'), ['metadata_cache', 'api_cache']);
    const songs = new Map<string, CachedSong>();
    for (const entry of entries) {
        const body = entry.key.slice('lyric_'.length);
        const suffix = ['_state', '_meta'].find(candidate => body.endsWith(candidate));
        const key = songKeyOf(suffix ? body.slice(0, -suffix.length) : body);
        if (!key || (suffix && !body.startsWith('online:'))) continue;
        const song = songs.get(key) ?? { key };
        if (suffix === '_state') {
            song.state = entry.data as OnlineLyricsState;
        } else if (suffix === '_meta') {
            // 旧版已有的名称旁存继续可读，不再为导出写入新旁存。
            if (entry.data && typeof entry.data === 'object' && 'title' in entry.data) song.title = String(entry.data.title || '');
        } else if (entry.data && typeof entry.data === 'object' && 'lines' in entry.data && Array.isArray(entry.data.lines)) {
            if (!song.lyrics || body.startsWith('online:')) song.lyrics = migrateLyricDataRenderHints(entry.data as LyricData).value;
        }
        songs.set(key, song);
    }
    const result: LibrarySong[] = [];
    for (const song of songs.values()) {
        const lyrics = resolveOnlineLyrics(song.state ?? null, song.lyrics ?? null);
        if (!lyrics) continue;
        const lines = lyrics.lines.filter(line => !isInterludeLine(line)).map(line => line.fullText);
        if (!lines.some(line => line.trim()) || resolveOnlineLyricsPureMusic(song.state ?? null, lines.join('\n'))) continue;
        result.push({ key: song.key, title: song.title || null, lines });
    }
    return result;
};
