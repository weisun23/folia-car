import type { LocalSong } from '../types';
import type { LocalLibraryAssignment, LocalLibraryEntity } from '../types/localLibrary';
import { buildLocalLibraryIndex, followEntityRedirect } from '../utils/localLibraryIndex';
import {
    getAlbumImportContextKey, getImportedAlbumName, getImportedArtistNames, normalizeLocalLibraryName,
} from '../utils/localLibraryNames';
import { appDatabase } from './appDatabase';

// 在导入的读写事务内按别名和主键预取数据。只有遇到重名，才需要目录、歌手重叠和专辑成员信息。

/** 合并后的目标可能没有原别名，沿重定向逐层补齐；已经读取的实体也用于截断循环。 */
const recordRedirects = (entities: Map<string, LocalLibraryEntity>, rows: Array<LocalLibraryEntity | undefined>) => {
    const next = new Set<string>();
    for (const entity of rows) {
        if (!entity) continue;
        entities.set(entity.id, entity);
        if (entity.mergedInto) next.add(entity.mergedInto);
    }
    return Array.from(next).filter(id => !entities.has(id));
};

/** 仅读取本批解析所需的库内记录，结果与原有按歌曲主键顺序遍历时的优先级一致。 */
export const prefetchImportAssignmentLookup = async (songs: LocalSong[], preserveNonImportAssignments: boolean) => {
    const { local_library_assignments: assignments, local_library_entities: catalog } = appDatabase;
    const current = await assignments.bulkGet(songs.map(song => song.id));
    const names = new Set<string>();
    const tracks = songs.map((song, position) => {
        const previous = current[position];
        const preserveAlbum = Boolean(preserveNonImportAssignments && previous && previous.albumOrigin !== 'import');
        const preserveArtist = Boolean(preserveNonImportAssignments && previous && previous.artistOrigin !== 'import');
        const artists = getImportedArtistNames(song);
        const album = getImportedAlbumName(song);
        const contextKey = album ? getAlbumImportContextKey(song, album) : undefined;
        const artistAliases = artists.map(normalizeLocalLibraryName);
        artistAliases.forEach(name => names.add(name));
        if (album) names.add(normalizeLocalLibraryName(album));
        return { song, artists, artistAliases, album, contextKey, previous, preserveAlbum, preserveArtist };
    });
    // 同一实体的多个别名都可能命中多值索引，先按主键去重。
    const entities = names.size
        ? await catalog.where('normalizedAliases').anyOf(Array.from(names)).distinct().toArray()
        : [];
    const existing = current.filter((row): row is LocalLibraryAssignment => Boolean(row));
    const index = buildLocalLibraryIndex(entities, existing);
    const { entitiesById, entityIdsByAlias, assignmentsBySongId } = index;
    // 只直接等待 Dexie 请求，避免嵌套异步函数返回时 IndexedDB 已经提交。
    let pending = recordRedirects(entitiesById, entities);
    while (pending.length) pending = recordRedirects(entitiesById, await catalog.bulkGet(pending));

    const contextKeys = new Set<string>();
    const memberAlbums = new Set<string>();
    const preferredIds = new Set<string>();
    for (const { artistAliases, album, contextKey, previous, preserveAlbum, preserveArtist } of tracks) {
        const albumIds = album ? entityIdsByAlias.get(`album:${normalizeLocalLibraryName(album)}`) ?? [] : [];
        if (!preserveAlbum && contextKey && albumIds.length > 1) {
            contextKeys.add(contextKey);
            if (previous?.albumEntityId) preferredIds.add(previous.albumEntityId);
        }
        const ambiguousArtist = artistAliases.some(name => (entityIdsByAlias.get(`artist:${name}`)?.length ?? 0) > 1);
        if (preserveArtist || !ambiguousArtist) continue;
        if (previous?.artistEntityIds.length) {
            previous.artistEntityIds.forEach(id => preferredIds.add(id));
        } else if (preserveAlbum) {
            if (previous?.albumEntityId) memberAlbums.add(previous.albumEntityId);
        } else {
            for (const id of albumIds) {
                const target = followEntityRedirect(id, entitiesById);
                if (target) memberAlbums.add(target);
            }
        }
    }

    // 同目录记录按主键最后一条有效归属为准。重扫改名或移动目录时，本批歌曲要用新位置参与计算。
    const albumContext = new Map<string, string>();
    const overlapArtists = new Set<string>();
    if (contextKeys.size) {
        const batch = new Map(tracks.map(track => [track.song.id, track.contextKey]));
        const contextById = new Map<string, string>();
        for (const key of contextKeys) {
            const ids = await appDatabase.local_music.where('albumContextKey').equals(key).primaryKeys();
            for (const id of ids) if (!batch.has(id)) contextById.set(id, key);
        }
        if (contextById.size) {
            const rows = await assignments.bulkGet(Array.from(contextById.keys()));
            for (const row of rows) if (row) assignmentsBySongId.set(row.songId, row);
        }
        for (const [id, key] of batch) {
            if (key && contextKeys.has(key)) contextById.set(id, key);
        }
        for (const id of Array.from(contextById.keys()).sort()) {
            const albumId = assignmentsBySongId.get(id)?.albumEntityId;
            if (albumId) albumContext.set(contextById.get(id)!, albumId);
        }
        albumContext.forEach(id => preferredIds.add(id));
        for (const { contextKey, preserveAlbum, previous, artistAliases } of tracks) {
            if (preserveAlbum || previous?.albumEntityId || !contextKey) continue;
            if (!contextKeys.has(contextKey) || albumContext.has(contextKey)) continue;
            artistAliases.forEach(name => overlapArtists.add(name));
        }
    }

    // 歌手重叠只看导入前的归属。一个名字可能对应多名歌手，需合并他们所在的全部专辑。
    const albumsByArtist = new Map<string, Set<string>>();
    const artistIds = entities.filter(item => item.normalizedAliases.some(name => overlapArtists.has(name))).map(e => e.id);
    if (artistIds.length) {
        const rows = await assignments.where('artistEntityIds').anyOf(artistIds).distinct().toArray();
        for (const { albumEntityId, artistEntityIds } of rows) {
            if (!albumEntityId) continue;
            for (const id of artistEntityIds) {
                for (const name of entitiesById.get(id)?.normalizedAliases ?? []) {
                    if (!overlapArtists.has(name)) continue;
                    const albums = albumsByArtist.get(name) ?? new Set<string>();
                    albums.add(albumEntityId);
                    albumsByArtist.set(name, albums);
                }
            }
        }
        for (const albums of albumsByArtist.values()) {
            if (albums.size === 1) albums.forEach(id => preferredIds.add(id));
        }
    }

    const artistsByAlbum = new Map<string, string[]>();
    if (memberAlbums.size) {
        // 同一专辑下的索引记录按歌曲主键排列，保留原归属顺序。
        const rows = await assignments.where('albumEntityId').anyOf(Array.from(memberAlbums)).toArray();
        for (const { albumEntityId, artistEntityIds } of rows) {
            if (!albumEntityId) continue;
            const artists = artistsByAlbum.get(albumEntityId) ?? [];
            artists.push(...artistEntityIds);
            artistEntityIds.forEach(id => preferredIds.add(id));
            artistsByAlbum.set(albumEntityId, artists);
        }
    }
    pending = Array.from(preferredIds).filter(id => !entitiesById.has(id));
    while (pending.length) pending = recordRedirects(entitiesById, await catalog.bulkGet(pending));
    return { tracks, index, albumContext, albumsByArtist, artistsByAlbum };
};
