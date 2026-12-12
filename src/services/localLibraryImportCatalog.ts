import type { LocalSong } from '../types';
import type { LocalLibraryAssignment, LocalLibraryEntity } from '../types/localLibrary';
import { appDatabase } from './appDatabase';
import { resolveEntityNames } from './localLibraryCatalogInternals';
import { prefetchImportAssignmentLookup } from './localLibraryImportLookup';
import { sanitizeLocalSongForStorage } from './repositories/localSongRepository';
import { isBlob } from '../utils/blobGuards';
import {
  deleteUnreferencedLocalCoverAssets,
  prepareLocalSongsCoverAssets,
} from './localCoverAssetService';

// src/services/localLibraryImportCatalog.ts
// Handles import/rescan assignment and the idempotent legacy bootstrap transaction.

/** 在同一事务读取批前归属，按导入顺序解析并只写入本批变更。 */
const assignImportedSongsInTransaction = async (
  songs: LocalSong[],
  preserveNonImportAssignments: boolean,
): Promise<string[]> => {
  if (songs.length === 0) return [];
  const existingSongs = await appDatabase.local_music.bulkGet(songs.map(song => song.id));
  const replacedCoverAssetIds = songs.flatMap((song, position) => {
    const previousAssetId = existingSongs[position]?.localCoverAssetId;
    return previousAssetId && previousAssetId !== song.localCoverAssetId ? [previousAssetId] : [];
  });
  const { tracks, index, albumContext, albumsByArtist, artistsByAlbum } =
    await prefetchImportAssignmentLookup(songs, preserveNonImportAssignments);
  const created: LocalLibraryEntity[] = [];
  const nextAssignments: LocalLibraryAssignment[] = [];
  tracks.forEach(track => {
    const { song, artists, artistAliases, album, contextKey, previous: current, preserveArtist, preserveAlbum } = track;
    let albumId = preserveAlbum ? current?.albumEntityId : undefined;
    if (!preserveAlbum && album && contextKey) {
      let preferredId = albumContext.get(contextKey) || current?.albumEntityId;
      if (!preferredId && albumsByArtist.size) {
        const overlaps = new Set<string>();
        artistAliases.forEach(name => albumsByArtist.get(name)?.forEach(id => overlaps.add(id)));
        if (overlaps.size === 1) preferredId = Array.from(overlaps)[0];
      }
      albumId = resolveEntityNames(created, 'album', [album], preferredId ? [preferredId] : [], index)[0];
      if (albumId) albumContext.set(contextKey, albumId);
    }
    const members = albumId ? artistsByAlbum.get(albumId) ?? [] : [];
    const preferredArtists = current?.artistEntityIds.length ? current.artistEntityIds : members;
    const artistIds = preserveArtist
      ? current?.artistEntityIds || []
      : resolveEntityNames(created, 'artist', artists, preferredArtists, index);
    if (albumId) {
      members.push(...artistIds);
      artistsByAlbum.set(albumId, members);
    }
    nextAssignments.push({
      songId: song.id,
      artistEntityIds: artistIds,
      artistOrigin: preserveArtist ? current?.artistOrigin || 'import' : 'import',
      albumEntityId: albumId,
      albumOrigin: preserveAlbum ? current?.albumOrigin || 'import' : 'import',
      updatedAt: Date.now(),
    });
  });

  const songsForStorage = songs.map((song, position) => {
    const persisted = sanitizeLocalSongForStorage(song);
    const existing = existingSongs[position] as (LocalSong & { embeddedCover?: unknown }) | undefined;
    return isBlob(existing?.embeddedCover) && (!song.localCoverAssetId || song.localCoverNeedsAssetMigration)
      ? { ...persisted, embeddedCover: existing.embeddedCover }
      : persisted;
  });

  await Promise.all([
    appDatabase.local_music.bulkPut(songsForStorage),
    created.length ? appDatabase.local_library_entities.bulkPut(created) : undefined,
    appDatabase.local_library_assignments.bulkPut(nextAssignments),
  ]);
  return replacedCoverAssetIds;
};

/** 分批导入并保护手动、匹配和拆分归属；失败时回收本批未被引用的封面。 */
export const assignImportedSongs = async (
  songs: LocalSong[],
  options: { preserveNonImportAssignments?: boolean } = {},
): Promise<void> => {
  const songsWithValidatedCovers = await prepareLocalSongsCoverAssets(songs);
  let replacedCoverAssetIds: string[];
  try {
    replacedCoverAssetIds = await appDatabase.transaction(
      'rw',
      [
        appDatabase.local_music,
        appDatabase.local_library_entities,
        appDatabase.local_library_assignments,
        appDatabase.local_cover_assets,
      ],
      () => assignImportedSongsInTransaction(songsWithValidatedCovers, options.preserveNonImportAssignments ?? true),
    );
  } catch (error) {
    console.error('[LocalLibrary] 本批曲目导入失败', { count: songs.length }, error);
    await deleteUnreferencedLocalCoverAssets(songsWithValidatedCovers.flatMap(song => (
      song.localCoverAssetId ? [song.localCoverAssetId] : []
    )));
    throw error;
  }
  await deleteUnreferencedLocalCoverAssets(replacedCoverAssetIds);
};

/** 旧版转换由 v0.8 升级完成。初始化只对比主键，避免重复反序列化歌词和封面。 */
export const ensureLocalLibraryInitialized = async (): Promise<void> => {
  const [songIds, assignedIds] = await Promise.all([
    appDatabase.local_music.toCollection().primaryKeys(),
    appDatabase.local_library_assignments.toCollection().primaryKeys(),
  ]);
  const assigned = new Set(assignedIds);
  const missingIds = songIds.filter(id => !assigned.has(id));
  if (!missingIds.length) return;
  const rows = await appDatabase.local_music.bulkGet(missingIds);
  const missing = rows.filter((song): song is LocalSong => Boolean(song));
  if (!missing.length) return;
  await assignImportedSongs(missing, { preserveNonImportAssignments: false });
  console.info('[LocalLibrary] 已补齐缺失的曲目归属', { count: missing.length });
};
