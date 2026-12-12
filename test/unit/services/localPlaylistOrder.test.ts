import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appDatabase } from '@/services/appDatabase';
import { reorderLocalPlaylistSongs } from '@/services/localPlaylistService';
import { putCacheEntry, readCacheEntry } from '@/services/repositories/cacheRepository';
import { moveQueueItem } from '@/utils/queueReorder';

// 在内存库验证车机歌单排序。显示范围可能只包含筛选命中的歌曲，或不含已经无法播放的条目。

const playlist = {
    id: 'list', name: '自建歌单', createdAt: 1, updatedAt: 1,
    songIds: ['a', 'hidden', 'b', 'c', 'added-later'],
};
const favorite = { ...playlist, id: 'likes', isFavorite: true };
const other = { ...playlist, id: 'other' };
const original = [favorite, playlist, other];

describe('本地自建歌单手动排序', () => {
    beforeEach(async () => {
        await appDatabase.delete();
        await appDatabase.open();
        await putCacheEntry('local_playlists', original);
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        await appDatabase.delete();
    });

    it('上移和下移只替换可见位置，保存后重开仍保留筛选外、后来加入的歌曲及其他歌单', async () => {
        const fullRead = vi.spyOn(appDatabase.local_music, 'toArray');
        const visible = ['a', 'b', 'c'];
        const up = moveQueueItem(visible, 1, 0);
        const down = moveQueueItem(up, 1, 2);
        expect(visible).toEqual(['a', 'b', 'c']);
        const changed = await reorderLocalPlaylistSongs('list', down);
        expect(changed?.songIds).toEqual(['b', 'hidden', 'c', 'a', 'added-later']);
        expect(fullRead).not.toHaveBeenCalled();
        appDatabase.close();
        await appDatabase.open();
        expect(await readCacheEntry('local_playlists')).toEqual([favorite, changed, other]);
    });

    it('拒绝收藏、已删除歌单和过期或重复的曲目，不改原有顺序', async () => {
        expect(await reorderLocalPlaylistSongs('likes', ['b', 'a'])).toBeNull();
        expect(await reorderLocalPlaylistSongs('missing', ['b', 'a'])).toBeNull();
        expect(await reorderLocalPlaylistSongs('list', ['removed', 'a'])).toBeNull();
        expect(await reorderLocalPlaylistSongs('list', ['b', 'b', 'a'])).toBeNull();
        expect(await readCacheEntry('local_playlists')).toEqual(original);
    });

    it('存储写失败可反馈给界面，事务保留原歌单', async () => {
        const failure = new Error('模拟写入失败');
        // 仓储通过 table(name) 获取事务内的表实例，在底层写请求处模拟真实存储失败。
        vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => { throw failure; });
        await expect(reorderLocalPlaylistSongs('list', ['c', 'b'])).rejects.toThrow(failure.message);
        expect(await readCacheEntry('local_playlists')).toEqual(original);
    });
});
