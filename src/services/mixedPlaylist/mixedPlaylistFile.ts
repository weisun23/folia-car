import type { LocalSong, SongResult } from '../../types';
import { getPlaybackSongKey } from '../../utils/appPlaybackGuards';
import { buildLocalQueue } from '../playbackAdapters';
import { mixedMediaId, mixedTrack, type MixedPlaylist, type MixedTrack } from './mixedPlaylist';

// 官方 folia-playlist v1 的可移植子集。内容一律按白名单重建，不能把任意 JSON 当作可播放歌曲。
export const MIXED_FILE_BYTES = 32 * 1024 * 1024;
const MAX_TRACKS = 20_000;
const record = (value: unknown): value is Record<string, unknown> =>
    value != null && typeof value === 'object' && !Array.isArray(value);
const duration = (value: unknown) =>
    typeof value === 'number' && value >= 0 && value <= 604800000 ? Math.floor(value) : 0;

// 歌名和文件名也可能来自标签或外部文件，拒绝混入地址、绝对路径和可疑的认证串。
const unsafeText = /[\\/=]|(?:https?|data|blob|content|file|javascript):|%2f|%5c|(?:cookie|token|authorization|password|api[-_]?key|secret)\s*:|bearer\s+\S+/i;
const text = (value: unknown) => {
    if (typeof value !== 'string') return '';
    const clean = value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim();
    return unsafeText.test(clean) ? '' : clean.slice(0, 512);
};
const display = (song: Record<string, unknown> | SongResult) => ({
    name: text(song.name),
    artists: Array.isArray(song.artists)
        ? song.artists.slice(0, 32).filter(record).map(artist => ({ id: 0, name: text(artist.name) })) : [],
    album: { id: 0, name: record(song.album) ? text(song.album.name) : '' },
    durationMs: duration(song.durationMs),
});

// 音频按媒体标识取，歌词可能另需公开数字歌曲编号。两者不同时，附带数据必须能独立核对编号。
const portableIdentity = (song: SongResult | Record<string, unknown>) => {
    const ref = song.sourceRef;
    if (!record(ref) || ref.kind !== 'online' || ref.variant === 'cloud'
        || song.sourceType === 'cloud' || song.t === 1 || song.t === 2) return null;
    const providerId = mixedMediaId(ref.providerId);
    const mediaId = mixedMediaId(ref.mediaId);
    const id = song.id == null ? mediaId : mixedMediaId(song.id);
    if (!providerId || !mediaId || !id) return null;
    const sourceRef = { kind: 'online' as const, providerId, mediaId };
    if (id === mediaId) return { id, sourceRef };
    const songId = Number(id);
    if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(songId)
        || !record(ref.providerData) || mixedMediaId(ref.providerData.songId) !== id) return null;
    return { id: songId, sourceRef: { ...sourceRef, providerData: { songId } } };
};

/** 只给本地条目写文件名、大小和时长，不输出本机曲库 id（Android 上包含持久 URI）。 */
export function exportMixedPlaylist(playlist: MixedPlaylist, localSongs: LocalSong[]) {
    const localIndex = new Map(localSongs.map(song => [song.id, song]));
    const entries: object[] = [];
    for (const track of playlist.tracks) {
        const ref = track.sourceRef;
        const song = display(track);
        if (ref.kind === 'local') {
            const match = localIndex.get(ref.mediaId);
            const fileName = text(match?.fileName);
            if (!match || !fileName) continue;
            const local = { fileName, fileSize: match.fileSize, durationMs: duration(match.duration) };
            entries.push({ source: 'local', addedAt: track.addedAt, song, local });
        } else {
            const identity = portableIdentity(track);
            if (!identity) continue;
            entries.push({ source: 'online', addedAt: track.addedAt, song: { ...song, ...identity } });
        }
    }
    const json = JSON.stringify({
        format: 'folia-playlist', version: 1, exportedAt: Date.now(), playlist: { name: text(playlist.name) || 'Folia', entries },
    });
    if (entries.length > MAX_TRACKS || new Blob([json]).size > MIXED_FILE_BYTES) throw new Error('Playlist too large');
    return { json, skipped: playlist.tracks.length - entries.length };
}

/** 文件只提供曲目标识和显示文本。原歌单的账号绑定不随文件传递，导入不发请求。 */
export function parseMixedPlaylist(json: string, localSongs: LocalSong[]) {
    if (json.length > MIXED_FILE_BYTES || new Blob([json]).size > MIXED_FILE_BYTES) throw new Error('Playlist too large');
    let data: unknown;
    try {
        data = JSON.parse(json.replace(/^\uFEFF/, ''));
    } catch {
        // JSON.parse 可能把原文片段带入异常，避免记录导入文件里的私人内容。
        throw new Error('Invalid playlist JSON');
    }
    if (!record(data) || data.format !== 'folia-playlist' || data.version !== 1 || !record(data.playlist)) {
        throw new Error('Unsupported playlist');
    }
    const { entries } = data.playlist;
    const name = text(data.playlist.name);
    if (!name || !Array.isArray(entries) || entries.length > MAX_TRACKS) throw new Error('Invalid playlist');
    const byName = new Map<string, LocalSong[]>();
    for (const local of localSongs) {
        const key = local.fileName.toLowerCase();
        const matches = byName.get(key) ?? [];
        matches.push(local);
        byName.set(key, matches);
    }

    const tracks: MixedTrack[] = [];
    const seen = new Set<string>();
    const now = Date.now();
    for (const entry of entries) {
        if (!record(entry) || !record(entry.song)) continue;
        let song: SongResult;
        if (entry.source === 'online') {
            const identity = portableIdentity(entry.song);
            if (!identity) continue;
            const details = display(entry.song);
            song = { ...details, ...identity, name: details.name || identity.sourceRef.mediaId };
        } else if (entry.source === 'local' && record(entry.local)) {
            const { fileName, fileSize, durationMs } = entry.local;
            const candidates = byName.get(text(fileName).toLowerCase()) ?? [];
            // 同名文件必须有额外证据且唯一，绝不从导入文件读取路径或打开 URI。
            const matches = candidates.filter(local => local.fileSize === fileSize
                || (duration(durationMs) > 0 && Math.abs(local.duration - duration(durationMs)) <= 1500));
            if (matches.length !== 1) continue;
            [song] = buildLocalQueue(matches);
        } else continue;
        const key = getPlaybackSongKey(song);
        if (seen.has(key)) continue;
        const addedAt = typeof entry.addedAt === 'number' && entry.addedAt > 0 && entry.addedAt <= 8.64e15
            ? Math.floor(entry.addedAt) : now + tracks.length;
        const track = mixedTrack(song, addedAt);
        if (track) {
            seen.add(key);
            tracks.push(track);
        }
    }
    if (entries.length && !tracks.length) throw new Error('No supported songs');
    return { name, tracks, skipped: entries.length - tracks.length };
}
