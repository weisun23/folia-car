import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { appDatabase } from '../../../src/services/appDatabase';
import { clearCacheByCategory } from '../../../src/services/db';
import { clearCoverAssets } from '../../../src/services/binaryAssetStore';
import * as cacheRepository from '../../../src/services/repositories/cacheRepository';
import type { LocalSong } from '../../../src/types';

// 仅使用内存IndexedDB验证清理范围和异常，文件系统能力只使用mock。
vi.mock('../../../src/services/localCoverAssetService', () => ({ cancelLocalCoverAssetMigration: vi.fn(), resetLocalCoverAssetRuntime: vi.fn() }));
afterEach(async () => { vi.restoreAllMocks(); vi.unstubAllGlobals(); await appDatabase.delete(); });

describe('设置页缓存清理边界', () => {
    it('清完六类缓存后保留歌曲、目录、会话和主题记录', async () => {
        await appDatabase.open();
        await appDatabase.local_music.put({ id: 'local-test', name: '本地测试曲' } as unknown as LocalSong);
        await appDatabase.session.put({ value: '测试会话' }, 'session-test');
        await appDatabase.theme_registry.put({ fingerprint: 'theme-test', name: '保留主题' });
        await cacheRepository.putCacheEntry('local_dir_handles', { test: '目录引用' });
        const cacheKeys = ['playlist_test', 'lyric_test', 'cover_test', 'audio_test', 'automix_profile_test', 'volume_balance_test'];
        for (const key of cacheKeys) await cacheRepository.putCacheEntry(key, '待清缓存');
        for (const category of ['playlist', 'lyrics', 'cover', 'media', 'analysis', 'volumeBalance'] as const) await clearCacheByCategory(category);
        for (const key of cacheKeys) expect(await cacheRepository.readCacheEntry(key)).toBeNull();
        expect(await appDatabase.local_music.get('local-test')).toMatchObject({ id: 'local-test' });
        expect(await appDatabase.session.get('session-test')).toEqual({ value: '测试会话' });
        expect(await appDatabase.theme_registry.get('theme-test')).toMatchObject({ name: '保留主题' });
        expect(await cacheRepository.readCacheEntry('local_dir_handles')).toEqual({ test: '目录引用' });
    });

    it('清理事务失败向设置页透传原始错误', async () => {
        const failure = new Error('测试事务失败');
        vi.spyOn(cacheRepository, 'clearBrowserCacheByCategory').mockRejectedValueOnce(failure);
        await expect(clearCacheByCategory('lyrics')).rejects.toBe(failure);
    });

    it('OPFS缓存目录不存在视为已清空', async () => {
        const getDirectoryHandle = vi.fn().mockRejectedValue(new DOMException('test missing', 'NotFoundError'));
        vi.stubGlobal('navigator', { storage: { getDirectory: vi.fn().mockResolvedValue({ getDirectoryHandle }) } });
        await expect(clearCoverAssets()).resolves.toBeUndefined();
    });

    it('OPFS删除权限错误向页面透传，不能伪装成空目录', async () => {
        await appDatabase.open();
        const failure = new DOMException('test denied', 'NotAllowedError');
        const removeEntry = vi.fn().mockRejectedValue(failure);
        const getDirectoryHandle = vi.fn().mockResolvedValue({ removeEntry });
        vi.stubGlobal('navigator', { storage: { getDirectory: vi.fn().mockResolvedValue({ getDirectoryHandle }) } });
        await expect(clearCacheByCategory('cover')).rejects.toBe(failure);
        expect(removeEntry).toHaveBeenCalledWith('covers', { recursive: true });
    });
});
