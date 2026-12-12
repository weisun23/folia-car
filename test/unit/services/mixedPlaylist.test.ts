import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LocalSong, SongResult } from '../../../src/types';
import { appDatabase } from '../../../src/services/appDatabase';
import { buildLocalQueue } from '../../../src/services/playbackAdapters';
import {
    appendMixedTracks, getMixedPlaylists, mixedOrigin, mixedPlaybackQueue, refreshMixedTracks, saveMixedPlaylist,
    type MixedPlaylist,
} from '../../../src/services/mixedPlaylist/mixedPlaylist';
import { exportMixedPlaylist, parseMixedPlaylist } from '../../../src/services/mixedPlaylist/mixedPlaylistFile';
import { putCacheEntry, readCacheEntry } from '../../../src/services/repositories/cacheRepository';
import { getPlaybackSongKey, isLocalPlaybackSong } from '../../../src/utils/appPlaybackGuards';
import { nextPlayableQueueSong, queueIndexOf } from '../../../src/utils/playbackNeighbors';
import { moveQueueItem } from '../../../src/utils/queueReorder';

// 用内存 IndexedDB 和模拟 Omni 验证车机歌单，不接触本机账号或联网。
const api = vi.hoisted(() => ({
    getProviderSummaries: vi.fn(), getActiveRequestGeneration: vi.fn(), getCollectionTracks: vi.fn(),
}));
vi.mock('../../../src/services/onlineMusic/omni', () => ({ omni: api }));

const online = (providerId: string, mediaId: string): SongResult => ({
    id: mediaId, name: 'Track ' + mediaId, durationMs: 1234,
    artists: [{ id: 0, name: 'Artist' }], album: { id: 0, name: 'Album', coverUrl: 'https://cover.invalid/private' },
    sourceRef: { kind: 'online', providerId, mediaId, providerData: { cookie: 'secret', mediaMid: 'mid123', url: 'https://private.invalid' } },
});
const local: LocalSong = {
    id: 'android:content://media/1', fileName: 'song.mp3', filePath: 'content://media/1', fileSize: 123,
    duration: 240000, title: 'Local track', titleOrigin: 'import', addedAt: 10, mimeType: 'audio/mpeg',
    importedMetadata: { title: 'Local track', titleSource: 'embedded', artistNames: ['Artist'] },
};
const first = online('alpha', '1');
const second = online('beta', '1');
const playlist = (songs: SongResult[]): MixedPlaylist => ({
    name: 'List', id: 'test', tracks: appendMixedTracks([], songs), updatedAt: 0,
});
const source = { providerId: 'alpha', type: 'playlist', id: '23', name: 'Original', providerData: { privateToken: 'secret' } };
const provider = (providerId: string, account = 'user1') => ({
    providerId, availability: { configured: true }, user: { id: account }, collections: [source],
});

beforeEach(() => {
    api.getProviderSummaries.mockReturnValue([provider('alpha'), provider('beta')]);
    api.getActiveRequestGeneration.mockReturnValue(1);
});
afterEach(async () => {
    vi.resetAllMocks();
    await appDatabase.api_cache.clear();
});

describe('聚合歌单的存储和播放', () => {
    it('保留添加顺序、跨平台同号和本地身份，播放下一首可跨来源；停用音源和被移除的本地曲目只跳过', () => {
        const [song] = buildLocalQueue([local]);
        const item = playlist([first, second, song, first, second]);
        expect(item.tracks.map(getPlaybackSongKey)).toEqual(['online:alpha:1', 'online:beta:1', 'local:' + local.id]);
        expect(item.tracks[0].sourceRef).toMatchObject({ providerData: { mediaMid: 'mid123' } });
        expect(JSON.stringify(item.tracks)).not.toMatch(/cookie|https|secret/);
        const queue = mixedPlaybackQueue(item.tracks, [local]);
        expect(isLocalPlaybackSong(queue[2])).toBe(true);
        expect(nextPlayableQueueSong(queue, queueIndexOf(queue, first), 'all', () => true)).toBe(queue[1]);
        expect(nextPlayableQueueSong(queue, queueIndexOf(queue, second), 'all', () => true)).toBe(queue[2]);
        expect(nextPlayableQueueSong(queue, 2, 'all', () => true)).toBe(queue[0]);
        api.getProviderSummaries.mockReturnValue([provider('alpha')]);
        expect(mixedPlaybackQueue(item.tracks, []).map(getPlaybackSongKey)).toEqual(['online:alpha:1']);
        expect(item.tracks).toHaveLength(3);
    });

    it('创建、调序、移除和改名后能重新打开，不覆盖并发修改或旧本地歌单', async () => {
        const original = [{ id: 'old', songIds: ['abc'] }];
        await putCacheEntry('local_playlists', original);
        const [added] = await saveMixedPlaylist(playlist([first, second]));
        const moved = moveQueueItem(added.tracks, 1, 0);
        await saveMixedPlaylist({ ...added, name: 'Renamed', tracks: moved });
        await expect(saveMixedPlaylist(added, true)).rejects.toThrow('Stale');
        const [read] = await getMixedPlaylists();
        expect(read.name).toBe('Renamed');
        expect(read.tracks.map(getPlaybackSongKey)).toEqual(['online:beta:1', 'online:alpha:1']);
        expect([...read.tracks].sort((a, b) => a.addedAt - b.addedAt)).toEqual(added.tracks);
        const [removed] = await saveMixedPlaylist({ ...read, tracks: read.tracks.slice(1) });
        expect(removed.tracks).toEqual([added.tracks[0]]);
        await saveMixedPlaylist(removed, true);
        expect(await getMixedPlaylists()).toEqual([]);
        expect(await readCacheEntry('local_playlists')).toEqual(original);
    });
});

describe('从原歌单更新', () => {
    it('榜单和临时推荐只转存歌曲，普通歌单的标识及 listId 不会被误判', () => {
        for (const list of ['listening-rank', 'toplist', 'radio']) {
            expect(mixedOrigin({ ...source, providerData: { list, listId: 'private-id', period: 'week' } })).toBeUndefined();
        }
        expect(mixedOrigin({ ...source, providerData: { virtualRecommendation: true } })).toBeUndefined();
        const ordinary = { ...source, id: 'radio-123', providerData: { listId: '123' } };
        expect(mixedOrigin(ordinary)).toMatchObject({ providerId: 'alpha', id: 'radio-123' });
    });

    it('按原账号和游标读取最后一页，更新仅追加新曲，不删除自选或原单已移除的条目', async () => {
        const original = { ...playlist([second, first]), origin: mixedOrigin(source) };
        expect(JSON.stringify(original.origin)).not.toContain('secret');
        api.getCollectionTracks.mockResolvedValueOnce({ items: [first], hasMore: true, nextOffset: 7 })
            .mockResolvedValueOnce({ items: [online('alpha', '5')], hasMore: false, nextOffset: 8 });
        const tracks = await refreshMixedTracks(original, new AbortController().signal);
        expect(api.getCollectionTracks).toHaveBeenLastCalledWith(source, { offset: 7, limit: 200 });
        expect(tracks.map(getPlaybackSongKey)).toEqual(['online:beta:1', 'online:alpha:1', 'online:alpha:5']);
    });

    it('已换账号、迟到的请求、无进展的分页不覆盖现有歌单', async () => {
        const original = { ...playlist([second]), origin: mixedOrigin(source) };
        const signal = new AbortController().signal;
        api.getProviderSummaries.mockReturnValue([provider('alpha', 'different')]);
        await expect(refreshMixedTracks(original, signal)).rejects.toThrow('account');
        expect(api.getCollectionTracks).not.toHaveBeenCalled();
        api.getProviderSummaries.mockReturnValue([provider('alpha')]);
        api.getCollectionTracks.mockResolvedValueOnce({ items: [first], hasMore: true, nextOffset: 0 });
        await expect(refreshMixedTracks(original, signal)).rejects.toThrow('Incomplete');
        api.getCollectionTracks.mockImplementationOnce(async () => {
            api.getActiveRequestGeneration.mockReturnValue(2);
            return { items: [first], hasMore: false, nextOffset: 1 };
        });
        await expect(refreshMixedTracks(original, signal)).rejects.toThrow('cancelled');
        expect(original.tracks.map(getPlaybackSongKey)).toEqual(['online:beta:1']);
    });
});

describe('Folia JSON 交换', () => {
    it('导出只携带基础元数据和来源标识，按本机曲库重新定位本地文件', () => {
        const item = playlist([first, ...buildLocalQueue([local]), second]);
        item.origin = mixedOrigin(source);
        item.tracks[0].name = 'content://private/track';
        item.tracks[0].album.name = 'C:\\Users\\private';
        item.tracks[0].artists[0].name = 'cookie:private';
        const file = exportMixedPlaylist(item, [local]);
        expect(file.skipped).toBe(0);
        expect(file.json).not.toMatch(/https|content:|cookie|user1|private|secret|providerData|mediaMid|filePath/i);
        const other = { ...local, id: 'other-device' };
        const imported = parseMixedPlaylist(file.json, [other]);
        expect(imported.tracks.map(getPlaybackSongKey)).toEqual(['online:alpha:1', 'local:other-device', 'online:beta:1']);
        expect(parseMixedPlaylist(file.json, [other, local]).skipped).toBe(1);
        expect(exportMixedPlaylist(item, []).skipped).toBe(1);
    });

    it('忽略外来播放地址、账号和来源附带数据；拒绝错配、伪造本地路径和 URL 标识', () => {
        const data = JSON.parse(exportMixedPlaylist(playlist([first]), []).json);
        const [entry] = data.playlist.entries;
        entry.song.url = 'file:///private/audio';
        entry.song.sourceRef.providerData = { url: 'https://private', cookie: 'secret' };
        entry.song.album.coverUrl = 'https://private/cover';
        data.playlist.origin = { sourceId: 'alpha', collectionId: '12', confirmedAt: 5 };
        data.playlist.entries.push(entry, { ...entry, song: { ...entry.song, id: 'different' } },
            { source: 'local', local: { path: local.filePath }, song: entry.song }, { source: 'online', song: online('beta', 'https://private/song') });
        const result = parseMixedPlaylist(JSON.stringify(data), [local]);
        expect(result.skipped).toBe(4);
        expect(result.tracks.map(getPlaybackSongKey)).toEqual(['online:alpha:1']);
        expect(JSON.stringify(result)).not.toMatch(/private|secret|cookie|url|confirmedAt|providerData/i);
        expect(api.getCollectionTracks).not.toHaveBeenCalled();
    });

    it('拒绝损坏、超限或版本不匹配的文件', () => {
        expect(() => parseMixedPlaylist('bad JSON', [])).toThrow();
        const file = { format: 'folia-playlist', version: 2, playlist: { name: 'Bad', entries: [] as unknown[] } };
        expect(() => parseMixedPlaylist(JSON.stringify(file), [])).toThrow();
        file.version = 1;
        file.playlist.entries = Array(20001).fill(null);
        expect(() => parseMixedPlaylist(JSON.stringify(file), [])).toThrow();
    });

    it('双标识歌曲两次往返仍能用数字编号请求歌词、用媒体编号播放，且不保留签名或地址', () => {
        const song = online('alpha', 'abcMID');
        song.id = 123;
        if (song.sourceRef?.kind !== 'online') throw new Error('Missing source');
        song.sourceRef.providerData = { songId: '123', cookie: 'secret', playbackUrl: 'https://private.invalid' };
        const item = playlist([song]);
        for (let count = 0; count < 2; count++) {
            const file = exportMixedPlaylist(item, []);
            expect(file.skipped).toBe(0);
            expect(file.json).not.toMatch(/private|secret|cookie|url/i);
            const data = JSON.parse(file.json);
            const entry = data.playlist.entries[0].song;
            expect(entry.id).toBe(123);
            expect(entry.sourceRef.providerData).toEqual({ songId: 123 });
            entry.sourceRef.providerData.url = 'https://private.invalid';
            item.tracks = parseMixedPlaylist(JSON.stringify(data), []).tracks;
            expect(Number(item.tracks[0].id)).toBe(123);
            expect(getPlaybackSongKey(item.tracks[0])).toBe('online:alpha:abcMID');
            expect(JSON.stringify(item.tracks)).not.toContain('private');
        }
    });

    it('公开歌曲编号须为正安全整数且可核验，导入和导出都拒绝缺失、异常或不匹配的佐证', () => {
        for (const value of ['0', '-1', '01', '1.5', '1e2', 'other', '9007199254740992', undefined, 567]) {
            const song = online('alpha', 'abcMID');
            song.id = typeof value === 'string' ? value : 123;
            if (song.sourceRef?.kind !== 'online') throw new Error('Missing source');
            song.sourceRef.providerData = value == null ? {} : { songId: value };
            const file = exportMixedPlaylist(playlist([first, song]), []);
            expect(file.skipped).toBe(1);
            const data = JSON.parse(file.json);
            data.playlist.entries.push({ source: 'online', song });
            expect(parseMixedPlaylist(JSON.stringify(data), []).skipped).toBe(1);
        }
    });

    it('账号云盘文件只在本机保留播放所需的文件标识，交换时双向跳过并计数', () => {
        const cloud = online('alpha', 'privateMedia');
        cloud.sourceRef = { kind: 'online', providerId: 'alpha', mediaId: 'privateMedia', variant: 'cloud',
            providerData: { fileId: 456, cookie: 'secret' } };
        const legacy: SongResult = { ...online('beta', 'privateLegacy'), sourceType: 'cloud' };
        const item = playlist([first, cloud, legacy]);
        expect(item.tracks[1].sourceRef).toEqual({ kind: 'online', providerId: 'alpha', mediaId: 'privateMedia',
            variant: 'cloud', providerData: { fileId: '456' } });
        const file = exportMixedPlaylist(item, []);
        expect(file.skipped).toBe(2);
        expect(file.json).not.toMatch(/private|cloud|fileId|secret/);
        const data = JSON.parse(file.json);
        data.playlist.entries.push({ source: 'online', song: cloud }, { source: 'online', song: legacy });
        const result = parseMixedPlaylist(JSON.stringify(data), []);
        expect(result.skipped).toBe(2);
        expect(result.tracks.map(getPlaybackSongKey)).toEqual(['online:alpha:1']);
    });
});
