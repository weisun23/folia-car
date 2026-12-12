import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mapNativeLocalTrack } from '@/android/localLibrary';
import { appDatabase } from '@/services/appDatabase';
import { getLocalSongs, saveLocalSongs } from '@/services/db';
import { assignImportedSongs, ensureLocalLibraryInitialized, splitEntity } from '@/services/localLibraryCatalogService';
import type { LocalLibraryEntity } from '@/types/localLibrary';

// 用 Android 的持久 URI 和相对目录验证分批导入、重扫及同名消歧，全部记录只存于内存数据库。

const song = (id: string, artist = '歌手', album = '现场', folder = '目录') => mapNativeLocalTrack({
    uri: `content://test/music/${id}`, name: `${id}.flac`, relativePath: `${folder}/${id}.flac`,
    title: id, artist, album, duration: 1234, size: 100, mimeType: 'audio/flac', lastModified: 1,
}, 'U盘');

const assignment = (id: string) => appDatabase.local_library_assignments.get(song(id).id);

describe('本地曲库索引与批量导入', () => {
    beforeEach(async () => {
        await appDatabase.delete();
        await appDatabase.open();
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        await appDatabase.delete();
    });

    it('每批 50 首只读取对应记录，重扫不重写已有实体', async () => {
        const tracks = Array.from({ length: 200 }, (_, i) => song(String(i), `歌手${i % 20}`, `专辑${i % 12}`));
        for (let i = 0; i < tracks.length; i += 50) await saveLocalSongs(tracks.slice(i, i + 50));
        await getLocalSongs();
        const songs = vi.spyOn(appDatabase.local_music, 'toArray');
        const entities = vi.spyOn(appDatabase.local_library_entities, 'toArray');
        const assignments = vi.spyOn(appDatabase.local_library_assignments, 'toArray');
        const reads = vi.spyOn(appDatabase.local_music, 'bulkGet');
        const songKeys = vi.spyOn(appDatabase.local_music, 'toCollection');
        const assignmentKeys = vi.spyOn(appDatabase.local_library_assignments, 'toCollection');
        const writes = vi.spyOn(appDatabase.local_library_entities, 'bulkPut');
        const batch = tracks.slice(50, 100);
        await saveLocalSongs(batch);

        expect(songs).not.toHaveBeenCalled();
        expect(entities).not.toHaveBeenCalled();
        expect(assignments).not.toHaveBeenCalled();
        expect(songKeys).not.toHaveBeenCalled();
        expect(assignmentKeys).not.toHaveBeenCalled();
        expect(reads).toHaveBeenCalledExactlyOnceWith(batch.map(track => track.id));
        expect(writes).not.toHaveBeenCalled();
        expect(await appDatabase.local_library_entities.count()).toBe(32);
        expect(await appDatabase.local_library_assignments.count()).toBe(200);
    });

    it('分批仅补本批归属，完整读取再补齐其他存量歌曲', async () => {
        const existing = song('existing');
        const imported = song('imported');
        await appDatabase.local_music.bulkPut([existing, imported]);
        await saveLocalSongs([imported]);
        expect(await assignment('imported')).toBeDefined();
        expect(await assignment('existing')).toBeUndefined();
        expect(await getLocalSongs()).toHaveLength(2);
        expect((await assignment('existing'))?.albumEntityId).toBe((await assignment('imported'))?.albumEntityId);
    });

    it('初始化只对比主键，归属总数相同时也能找到缺失项', async () => {
        const kept = song('kept');
        const lost = song('lost');
        await assignImportedSongs([kept, lost]);
        const original = (await assignment('kept'))!;
        await appDatabase.local_library_assignments.delete(lost.id);
        await appDatabase.local_library_assignments.put({ ...original, songId: 'orphan' });
        const fullSongs = vi.spyOn(appDatabase.local_music, 'toArray');
        const fullAssignments = vi.spyOn(appDatabase.local_library_assignments, 'toArray');
        const reads = vi.spyOn(appDatabase.local_music, 'bulkGet');
        await ensureLocalLibraryInitialized();
        expect(await assignment('kept')).toEqual(original);
        expect((await assignment('lost'))?.artistEntityIds).toEqual(original.artistEntityIds);
        expect(fullSongs).not.toHaveBeenCalled();
        expect(fullAssignments).not.toHaveBeenCalled();
        expect(reads.mock.calls.every(([ids]) => ids.length === 1 && ids[0] === lost.id)).toBe(true);
        reads.mockClear();
        await ensureLocalLibraryInitialized();
        expect(reads).not.toHaveBeenCalled();
    });

    it('别名匹配后沿多级合并链取最终实体，同一批复用新实体', async () => {
        const entities: LocalLibraryEntity[] = ['甲', '乙', '丙'].map((name, i, names) => ({
            id: name, displayName: name, aliases: [name], normalizedAliases: [name], kind: 'artist',
            mergedInto: names[i + 1], createdAt: 1, updatedAt: 1,
        }));
        await appDatabase.local_library_entities.bulkPut(entities);
        await assignImportedSongs([song('one', '甲/新歌手'), song('two', '新歌手；甲')]);
        const first = (await assignment('one'))!;
        const second = (await assignment('two'))!;
        expect(first.artistEntityIds[0]).toBe('丙');
        expect(second.artistEntityIds).toEqual([...first.artistEntityIds].reverse());
        expect(second.albumEntityId).toBe(first.albumEntityId);
        expect(await appDatabase.local_library_entities.count()).toBe(5);
    });

    it('同名专辑优先取目录归属，其次使用歌手唯一归属，跨批保护手动拆分', async () => {
        const a = song('a', '甲', '现场', '甲');
        const b = song('b', '乙', '现场', '乙');
        await assignImportedSongs([a, b]);
        const original = (await assignment('a'))!.albumEntityId!;
        const split = await splitEntity(original, [b.id], '现场');
        await saveLocalSongs([song('c', '甲', '现场', '乙'), song('d', '乙', '现场', '新目录'), b]);
        expect((await assignment('c'))?.albumEntityId).toBe(split.id);
        expect((await assignment('d'))?.albumEntityId).toBe(split.id);
        expect(await assignment('b')).toMatchObject({ albumEntityId: split.id, albumOrigin: 'split' });
    });

    it('同名歌手按各自专辑成员区分，已有歌手归属优先', async () => {
        const a = song('a', '歌手', '第一张');
        const b = song('b', '歌手', '第二张');
        await assignImportedSongs([a, b]);
        const original = (await assignment('a'))!.artistEntityIds[0];
        const split = await splitEntity(original, [b.id], '歌手');
        await saveLocalSongs([song('c', '歌手', '第二张'), song('d', '歌手', '第一张'), song('a', '歌手', '第二张')]);
        expect((await assignment('c'))?.artistEntityIds).toEqual([split.id]);
        expect((await assignment('d'))?.artistEntityIds).toEqual([original]);
        expect((await assignment('a'))?.artistEntityIds).toEqual([original]);
    });

    it('目录或专辑变化时更新索引，清空专辑后删除旧键', async () => {
        const track = song('a');
        await assignImportedSongs([track]);
        const stored = (await appDatabase.local_music.get(track.id))!;
        expect(stored.albumContextKey).toBe('u盘/目录\u0000content://test/music\u0000现场');
        await assignImportedSongs([{ ...stored, ...song('a', '歌手', '改名', '新目录') }]);
        const changed = (await appDatabase.local_music.get(track.id))!;
        expect(changed.albumContextKey).toBe('u盘/新目录\u0000content://test/music\u0000改名');
        await assignImportedSongs([{ ...changed, ...song('a', '歌手', '') }]);
        expect(await appDatabase.local_music.get(track.id)).not.toHaveProperty('albumContextKey');
    });
});
