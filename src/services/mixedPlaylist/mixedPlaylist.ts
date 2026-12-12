import type { LocalSong, SongResult } from '../../types';
import type { PlaybackSourceRef, ProviderCollection } from '../../types/onlineMusic';
import { appendUniqueByKey } from '../../library/core/collection/collectionPaging';
import { syncRemainingCollectionPages } from '../../library/core/collection/resource/onlineCollectionSync.service';
import { getPlaybackSongKey, getPlaybackSourceRef } from '../../utils/appPlaybackGuards';
import { appDatabase } from '../appDatabase';
import { omni } from '../onlineMusic/omni';
import { buildLocalQueue } from '../playbackAdapters';
import { putCacheEntry, readCacheEntry } from '../repositories/cacheRepository';

// 聚合歌单与旧本地歌单分别保存，防止本地曲库修复流程清除其他来源的条目。
const CACHE_KEY = 'mixed_playlists';
type MixedSource = Extract<PlaybackSourceRef, { kind: 'online' | 'local' }>;
export type MixedTrack = SongResult & { sourceRef: MixedSource; addedAt: number };
export type MixedOrigin = Pick<ProviderCollection, 'providerId' | 'id' | 'type' | 'name'> & { accountId?: string };

export type MixedPlaylist = {
    id: string;
    name: string;
    tracks: MixedTrack[];
    origin?: MixedOrigin;
    updatedAt: number;
};

/** 只保留播放所需的公开标识，禁止保存随曲目返回的地址、签名、账号或鉴权数据。 */
export const mixedMediaId = (value: unknown): string => {
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return String(value);
    return typeof value === 'string' && /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,159}$/.test(value)
        && !['__proto__', 'prototype', 'constructor', '.', '..'].includes(value) ? value : '';
};

/** 播放时按来源重新向 Omni 取地址，本地歌只保留本机引用。 */
export function mixedTrack(song: SongResult, addedAt: number): MixedTrack | null {
    const ref = getPlaybackSourceRef(song);
    if (ref.kind !== 'local' && ref.kind !== 'online') return null;
    if (!ref.mediaId || (ref.kind === 'online' && (!mixedMediaId(ref.providerId) || !mixedMediaId(ref.mediaId)))) {
        return null;
    }
    const sourceRef: MixedSource = ref.kind === 'local'
        ? { kind: 'local', mediaId: ref.mediaId }
        : { kind: 'online', providerId: ref.providerId, mediaId: ref.mediaId };
    if (sourceRef.kind === 'online' && ref.kind === 'online') {
        // 有些平台的歌曲、媒体和专辑使用不同 id，仅保留这些标识符。
        const ids: Record<string, string> = {};
        if (ref.variant === 'cloud' || song.sourceType === 'cloud' || song.t === 1 || song.t === 2) {
            // 云盘文件标识仅用于本机原来源播放，文件交换时整条跳过。
            sourceRef.variant = 'cloud';
            const fileId = mixedMediaId(ref.providerData?.fileId);
            if (fileId) ids.fileId = fileId;
        }
        for (const key of ['songId', 'albumId', 'albumAudioId', 'mixSongId', 'catalogLookupId', 'mediaMid', 'albumMid']) {
            const value = mixedMediaId(ref.providerData?.[key]);
            if (value) ids[key] = value;
        }
        if (Object.keys(ids).length) sourceRef.providerData = ids;
    }
    return {
        id: ref.kind === 'local' || mixedMediaId(song.id) ? song.id : ref.mediaId,
        name: song.name,
        artists: song.artists.map(({ id, name }) => ({ id, name })),
        album: { id: song.album.id, name: song.album.name },
        durationMs: song.durationMs,
        sourceRef,
        addedAt,
    };
}

/** 按操作先后追加；同平台同一首只收一次，不合并不同平台的同号歌曲。 */
export function appendMixedTracks(current: MixedTrack[], songs: SongResult[]): MixedTrack[] {
    const now = Math.max(Date.now(), current.reduce((max, track) => Math.max(max, track.addedAt), 0) + 1);
    const incoming = songs.map((song, index) => mixedTrack(song, now + index)).filter(track => track !== null);
    return appendUniqueByKey(current, incoming, getPlaybackSongKey);
}

/** 只绑定转存时的账号标识。刷新时从当前账号重新取得歌单参数，不保存账号快照。 */
export function mixedOrigin(collection: ProviderCollection): MixedOrigin | undefined {
    const { providerId, id, name, type } = collection;
    if (type !== 'playlist' && type !== 'album') return;
    // 榜单、电台和临时推荐也会以歌单展示，脱离专属参数不能按普通歌单刷新；仅转存歌曲。
    // 普通歌单也可能带有 listId 或特殊前缀，只看来源明确给出的集合类别。
    const data = collection.providerData;
    if (type === 'playlist' && (data?.virtualRecommendation === true || (typeof data?.list === 'string' && data.list))) return;
    const provider = omni.getProviderSummaries().find(item => item.providerId === providerId);
    const accountId = provider?.user?.id;
    return { providerId, id, name, type, ...(accountId == null ? {} : { accountId: String(accountId) }) };
}

/** 读完所有页才提交。保留手动顺序和原歌单里已删除的歌曲，仅追加新歌。 */
export async function refreshMixedTracks(playlist: MixedPlaylist, signal: AbortSignal): Promise<MixedTrack[]> {
    const origin = playlist.origin;
    if (!origin) throw new Error('Missing playlist origin');
    const getProvider = () => omni.getProviderSummaries().find(item => item.providerId === origin.providerId);
    const provider = getProvider();
    const generation = omni.getActiveRequestGeneration();
    const isCancelled = () => signal.aborted || generation !== omni.getActiveRequestGeneration()
        || !getProvider()?.availability.configured || getProvider()?.user?.id !== provider?.user?.id;
    if (!provider?.availability.configured || (origin.accountId && String(provider.user?.id) !== origin.accountId)) {
        throw new Error('Playlist account unavailable');
    }
    const collection = provider.collections.find(item => item.type === origin.type && String(item.id) === String(origin.id))
        ?? { id: origin.id, providerId: origin.providerId, name: origin.name, type: origin.type };
    console.info('[MixedPlaylist] 更新原歌单', { providerId: origin.providerId, count: playlist.tracks.length });
    const result = await syncRemainingCollectionPages<SongResult>({
        initialItems: [],
        startOffset: 0,
        fetchPage: offset => omni.getCollectionTracks(collection, { offset, limit: 200 }),
        getKey: getPlaybackSongKey,
        onPage: () => {},
        isCancelled,
    });
    if (isCancelled() || result.status === 'cancelled') throw new Error('Playlist refresh cancelled');
    if (result.status === 'failed') throw result.error;
    if (!result.whole || !result.items.length || result.items.some(song => {
        const source = getPlaybackSourceRef(song);
        return source.kind !== 'online' || source.providerId !== origin.providerId;
    })) throw new Error('Incomplete playlist response');
    return appendMixedTracks(playlist.tracks, result.items);
}

/** 关掉的来源及丢失的本地歌仍留在歌单，播放时才跳过。 */
export function mixedPlaybackQueue(tracks: MixedTrack[], localSongs: LocalSong[]): SongResult[] {
    const sources = new Set(omni.getProviderSummaries().filter(item => item.availability.configured).map(item => item.providerId));
    const localIndex = tracks.some(track => track.sourceRef.kind === 'local')
        ? new Map(localSongs.map(song => [song.id, song])) : null;
    return tracks.flatMap<SongResult>(track => {
        if (track.sourceRef.kind === 'online') return sources.has(track.sourceRef.providerId) ? [track] : [];
        const local = localIndex?.get(track.sourceRef.mediaId);
        return local ? buildLocalQueue([local]) : [];
    });
}

/** 按本机创建顺序读取，读取失败向界面报告，避免把旧数据当作空表覆盖。 */
export async function getMixedPlaylists(): Promise<MixedPlaylist[]> {
    return await readCacheEntry<MixedPlaylist[]>(CACHE_KEY) ?? [];
}

/** 改名、加歌、调序、更新和删除只改目标歌单；过期的对话框不能覆盖新版本。 */
export async function saveMixedPlaylist(draft: MixedPlaylist, remove = false): Promise<MixedPlaylist[]> {
    const name = draft.name.trim();
    if (!name) throw new Error('Missing playlist name');
    const playlists = await appDatabase.transaction('rw', appDatabase.api_cache, async () => {
        const current = await getMixedPlaylists();
        const index = current.findIndex(item => item.id === draft.id);
        if ((index < 0 && (draft.updatedAt || remove)) || (index >= 0 && current[index].updatedAt !== draft.updatedAt)) {
            throw new Error('Stale playlist revision');
        }
        const next = { ...draft, name, updatedAt: Math.max(Date.now(), draft.updatedAt + 1) };
        if (remove) current.splice(index, 1);
        else if (index < 0) current.push(next);
        else current[index] = next;
        await putCacheEntry(CACHE_KEY, current);
        return current;
    });
    console.info('[MixedPlaylist] 保存歌单', { remove, count: draft.tracks.length, total: playlists.length });
    return playlists;
}
