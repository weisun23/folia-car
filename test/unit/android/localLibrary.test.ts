import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mapNativeLocalTrack, importAndroidFolder } from '../../../src/android/localLibrary';
import type { NativeLocalTrack } from '../../../src/android/nativeBridge';
import type { LocalSong } from '../../../src/types';

const runtime = vi.hoisted(() => ({ records: new Map<string, LocalSong>(), roots: [] as Array<{ uri: string; name: string; trackIds?: string[] }>, scanned: [] as NativeLocalTrack[], scanError: null as Error | null }));
vi.mock('../../../src/android/nativeBridge', () => ({ FoliaCar: {
    pickDirectory: async () => ({ uri: 'content://root' }),
    scanDirectory: async () => { if (runtime.scanError) throw runtime.scanError; return { rootName: 'music', songs: runtime.scanned }; },
} }));
vi.mock('../../../src/services/db', () => ({
    getLocalSongs: async () => [...runtime.records.values()],
    saveLocalSongs: async (songs: LocalSong[]) => { for (const song of songs) runtime.records.set(song.id, song); },
    deleteLocalSongs: async (ids: string[]) => { for (const id of ids) runtime.records.delete(id); },
    getFromCache: async () => runtime.roots,
    saveToCache: async (_key: string, roots: typeof runtime.roots) => { runtime.roots = roots; },
}));

beforeEach(() => { runtime.records.clear(); runtime.roots = []; runtime.scanned = []; runtime.scanError = null; vi.stubGlobal('window', new EventTarget()); });
afterEach(() => vi.unstubAllGlobals());

const file: NativeLocalTrack = { uri: 'content://provider/tree/music/document/song', name: '歌曲.flac', title: '歌曲', artist: '歌手', album: '专辑', duration: 180000, size: 4000, mimeType: 'audio/flac', lastModified: 123, relativePath: '专辑/歌曲.flac' };

describe('Android 本地曲库接入', () => {
    it('保留持久URI和原生元数据，不复制音频', () => {
        const song = mapNativeLocalTrack(file, 'U盘');
        expect(song.filePath).toBe(file.uri);
        expect(song.duration).toBe(180000);
        expect(song.importedMetadata.artistNames).toEqual(['歌手']);
        expect(song.folderName).toBe('U盘/专辑');
        expect(song.fileHandle).toBeUndefined();
    });
    it('同一文件重扫保持主键，保护已有歌单引用', () => {
        expect(mapNativeLocalTrack(file, '旧名称').id).toBe(mapNativeLocalTrack({ ...file, title: '新标题' }, '新名称').id);
        expect(mapNativeLocalTrack(file, 'U盘').id).not.toBe(mapNativeLocalTrack({ ...file, uri: `${file.uri}-other` }, 'U盘').id);
    });

    it('完整刷新仅移除该根目录中已经不存在的曲目', async () => {
        const removed = { ...file, uri: 'content://root/a', name: 'a.flac' };
        const kept = { ...file, uri: 'content://root/b', name: 'b.flac' };
        const other = mapNativeLocalTrack({ ...file, uri: 'content://other/c' }, 'other');
        runtime.records.set(other.id, other);
        runtime.scanned = [removed, kept];
        await importAndroidFolder();
        runtime.scanned = [kept];
        await importAndroidFolder('music');
        expect([...runtime.records.keys()].sort()).toEqual([other.id, mapNativeLocalTrack(kept, 'music').id].sort());
    });

    it('空目录的成功刷新也会清除原有索引', async () => {
        runtime.scanned = [file];
        await importAndroidFolder();
        runtime.scanned = [];
        await importAndroidFolder('music');
        expect(runtime.records.size).toBe(0);
    });

    it('扫描失败保留原有曲目，不把权限失效当成空目录', async () => {
        runtime.scanned = [file];
        await importAndroidFolder();
        runtime.scanError = new Error('directory unavailable');
        await expect(importAndroidFolder('music')).rejects.toThrow('directory unavailable');
        expect(runtime.records.has(mapNativeLocalTrack(file, 'music').id)).toBe(true);
    });
});
