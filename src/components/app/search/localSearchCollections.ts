import type { TFunction } from 'i18next';
import type { LocalPlaylist, LocalSong } from '../../../types';
import type { ProviderArtistSummary } from '../../../types/onlineMusic';
import type { LocalLibraryDisplayCatalog } from '../../../services/playbackAdapters';
import { buildLocalHomeGroups, type LocalHomeGroups } from '../../../library/core/home/localHomeModel';
import { applyLocalCollectionCoverOverrides } from '../../../library/core/collection/cover/localCollectionCover';
import { localCollectionCovers } from '../../../library/core/collection/cover/localCollectionCovers.service';
import { getLocalCoverAssetUrl } from '../../../services/localCoverAssetUrl';
import { getMixedPlaylists } from '../../../services/mixedPlaylist/mixedPlaylist';
import type { SearchCollectionResult, SearchKind } from '../../../stores/useSearchNavigationStore';
import { createLocalGridViewCollection } from '../home/gridViewCollectionAdapters';


// 本地分类沿用首页分组、自定义封面和合并后的实体编号，打开结果时与首页看到同一份目录。

/** 只在用户第一次查本地集合时生成分组，曲库变化后由调用方更新读取函数。 */
export const createLocalSearchCollectionsReader = (
    songs: LocalSong[], playlists: LocalPlaylist[], catalog: LocalLibraryDisplayCatalog & { ready?: boolean }, t: TFunction,
) => {
    let groups: LocalHomeGroups | undefined;
    let songArtists: Map<string, ProviderArtistSummary[]> | undefined;
    return async (kind: Exclude<SearchKind, 'song'>): Promise<SearchCollectionResult[]> => {
        groups ??= buildLocalHomeGroups(songs, playlists, t, catalog.ready === false ? undefined : catalog, getLocalCoverAssetUrl);
        const overrides = localCollectionCovers.getSnapshot();
        if (kind === 'artist') return applyLocalCollectionCoverOverrides(groups.artists, overrides).map(createLocalGridViewCollection);
        if (kind === 'playlist') {
            const local = applyLocalCollectionCoverOverrides(groups.playlists, overrides).map(createLocalGridViewCollection);
            const mixed = await getMixedPlaylists();
            return [...local, ...mixed.map(item => ({
                source: 'mixed' as const, type: 'playlist' as const, id: item.id, name: item.name, trackCount: item.tracks.length,
            }))];
        }

        // 专辑支持按歌手名检索，从已分组的歌手建立一次反查表，避免为每张专辑扫描曲库。
        if (!songArtists) {
            songArtists = new Map();
            for (const group of groups.artists) {
                if (group.isVirtual) continue;
                const artist = { id: group.id, name: group.name, entityId: group.entityId };
                for (const song of group.songs) {
                    const artists = songArtists.get(song.id) ?? [];
                    artists.push(artist);
                    songArtists.set(song.id, artists);
                }
            }
        }
        const bySong = songArtists;
        return applyLocalCollectionCoverOverrides(groups.albums, overrides).map(group => {
            const artists = new Set(group.songs.flatMap(song => bySong.get(song.id) ?? []));
            return { ...createLocalGridViewCollection(group), artists: [...artists] };
        });
    };
};
