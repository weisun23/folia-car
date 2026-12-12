import type { LocalSong } from '../../types';
import { isBlob } from '../../utils/blobGuards';
import { refreshLocalSongAlbumContextKey } from '../../utils/localLibraryNames';
import { migrateLocalSongsRenderHints, migrateMatchedLyricsCarrierRenderHints } from '../../utils/lyrics/storageMigration';
import { appDatabase } from '../appDatabase';

// src/services/repositories/localSongRepository.ts
// Stores sanitized local-song records while retaining the existing read-time lyric migrations.

/** 重扫可能变更目录或专辑名，每次写入都按新标签重算索引。 */
export const sanitizeLocalSongForStorage = (song: LocalSong): LocalSong => {
  const normalizedSong = migrateMatchedLyricsCarrierRenderHints(song).value ?? song;
  const { fileHandle, embeddedCover: _legacyCover, ...persistedSong } = normalizedSong as LocalSong & {
    embeddedCover?: unknown;
  };
  refreshLocalSongAlbumContextKey(persistedSong);
  return persistedSong;
};

const normalizeLocalSongFromStorage = (song: LocalSong): { value: LocalSong; changed: boolean } => {
  const legacySong = song as LocalSong & { embeddedCover?: unknown };
  if (legacySong.embeddedCover === undefined) return { value: song, changed: false };
  const { embeddedCover, ...normalizedSong } = legacySong;
  // A valid legacy Blob remains in IndexedDB until the background migrator commits external storage.
  return { value: normalizedSong, changed: !isBlob(embeddedCover) };
};

export const putLocalSong = async (song: LocalSong): Promise<void> => {
  await appDatabase.local_music.put(sanitizeLocalSongForStorage(song));
};

export const putLocalSongs = async (songs: LocalSong[]): Promise<void> => {
  if (songs.length > 0) {
    await appDatabase.local_music.bulkPut(songs.map(sanitizeLocalSongForStorage));
  }
};

// Applies the read-time cover sanitization and lyric render-hint migration, writing changed records back in the background.
const migrateStoredLocalSongs = (storedSongs: LocalSong[]): LocalSong[] => {
  const normalized = storedSongs.map(normalizeLocalSongFromStorage);
  const sanitizedSongs = normalized.filter(item => item.changed).map(item => item.value);
  if (sanitizedSongs.length > 0) {
    void putLocalSongs(sanitizedSongs).catch(error => {
      console.warn('[DB] Failed to write back sanitized local song covers', error);
    });
  }

  const migration = migrateLocalSongsRenderHints(normalized.map(item => item.value));
  if (migration.changedSongs.length > 0) {
    void putLocalSongs(migration.changedSongs).catch(error => {
      console.warn('[DB] Failed to write back migrated local song lyrics', error);
    });
  }
  return migration.value;
};

/** 回退旧版再升级不会重新触发数据库迁移。利用完整读取的结果识别旧版新增或改名的歌曲，只修正这些键。 */
export const readLocalSongs = async (): Promise<LocalSong[]> => {
  const songs = await appDatabase.local_music.toArray();
  const changedIds = songs.filter(refreshLocalSongAlbumContextKey).map(song => song.id);
  if (changedIds.length) {
    // 在写事务内按最新记录重算，避免覆盖读取后发生的编辑和封面迁移。
    await appDatabase.local_music.where(':id').anyOf(changedIds).modify(refreshLocalSongAlbumContextKey);
    console.info('[LocalLibrary] 已更新旧版写入的专辑索引', { count: changedIds.length });
  }
  return migrateStoredLocalSongs(songs);
};

// 按主键读一条记录，读时迁移与 readLocalSongs 一致；播放和匹配路径只关心一首歌时用它，不读整张表。
export const readLocalSong = async (id: string): Promise<LocalSong | undefined> => {
  const storedSong = await appDatabase.local_music.get(id);
  return storedSong ? migrateStoredLocalSongs([storedSong])[0] : undefined;
};

export const removeLocalSong = async (id: string): Promise<void> => {
  await appDatabase.local_music.delete(id);
};

export const removeLocalSongs = async (ids: string[]): Promise<void> => {
  if (ids.length > 0) {
    await appDatabase.local_music.bulkDelete(ids);
  }
};

