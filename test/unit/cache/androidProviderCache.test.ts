import 'fake-indexeddb/auto';
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearProviderCache, getProviderCacheUsage } from '@/android/providerCache';
import { appDatabase } from '@/services/appDatabase';
import { putCacheEntry, readCacheEntry } from '@/services/repositories/cacheRepository';

// 仅用内存 IndexedDB、模拟的 OPFS 和合成的原生分片统计验证平台清理，包含停用平台。
const native = vi.hoisted(() => ({ getProviderCacheUsage: vi.fn(), clearProviderCache: vi.fn() }));
vi.mock('@/android/nativeBridge', () => ({ FoliaCar: native, isAndroidCar: () => true }));
vi.mock('@/services/db', () => ({ getFromCache: vi.fn(), saveToCache: vi.fn(), removeFromCache: vi.fn() }));
vi.mock('@/services/onlineMusic/omni', () => ({
    omni: { getProviderSettings: () => [{ providerId: 'one', enabled: false }, { providerId: 'one-more', enabled: true }] },
}));

const descriptor = { backend: 'opfs', size: 768, mimeType: 'image/jpeg', updatedAt: 123 };
const removeEntry = vi.fn();
beforeEach(async () => {
    await appDatabase.open();
    native.getProviderCacheUsage.mockResolvedValue({ one: 1000, 'one-more': 2000, unknown: 4000 });
    native.clearProviderCache.mockResolvedValue({ protectedSongs: ['online:one:active', 'online:one:next'] });
    const covers = { removeEntry: removeEntry.mockResolvedValue(undefined) };
    const root = { getDirectoryHandle: async () => ({ getDirectoryHandle: async () => covers }) };
    vi.stubGlobal('navigator', { storage: { getDirectory: async () => root } });
});
afterEach(async () => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    await appDatabase.delete();
});

describe('车机按平台统计和清理歌曲缓存', () => {
    it('统计原生音频和网页媒体，按完整平台键区分，忽略共享图库和歌词自选记录', async () => {
        const lyrics = { lines: ['测试'] };
        await putCacheEntry('audio_online:one:1', new Blob(['audio']));
        await putCacheEntry('audioLevel_online:one:1', 'high');
        await putCacheEntry('cover_v2_online:one:1', descriptor);
        await putCacheEntry('cover_online:one-more:1', new Blob(['cover']));
        await putCacheEntry('lyric_online:one:1', lyrics);
        await putCacheEntry('lyric_online:one:1_state', { importedLyrics: lyrics });
        await putCacheEntry('cover_android_grid_thumb512_v1_https://example.invalid/one', descriptor);
        await putCacheEntry('audio_online:unknown:1', new Blob(['other']));
        expect(await getProviderCacheUsage()).toEqual({
            one: {
                media: 1005 + JSON.stringify('high').length,
                cover: descriptor.size + JSON.stringify(descriptor).length,
                lyrics: JSON.stringify(lyrics).length,
            },
            'one-more': { media: 2000, cover: 5, lyrics: 0 },
        });
    });

    it('停用平台仍可清理，保留活动歌曲、其他来源、登录收藏、配置和没有明确归属的条目', async () => {
        const removed = [
            'audio_online:one:1', 'audioLevel_online:one:1', 'replayGain_online:one:1',
            'lyric_online:one:1', 'cover_online:one:1', 'cover_v2_online:one:2',
        ];
        const kept = [
            'online_provider_one_user_profile', 'user_liked_songs', 'last_queue', 'local_dir_handles',
            'lyric_online:one:1_state', 'lyric_online:one:1_meta', 'theme_online:one:1', 'playlist_detail_1',
            'audio_1', 'cover_cloud_1', 'cover_android_grid_https://example.invalid/one', 'lyric_local:1',
            'audio_online:one-more:1', 'cover_online:unknown:1', 'cover_online:one:', 'lyric_navidrome:1',
            'cover_online:one:active', 'audio_online:one:active', 'lyric_online:one:next',
        ];
        for (const key of [...removed, ...kept]) await putCacheEntry(key, 'test');
        await putCacheEntry('cover_v2_online:one:2', descriptor);
        await putCacheEntry('cover_online:one:active', descriptor);
        await appDatabase.session.put('test', 'settings');
        await clearProviderCache('one');
        expect(native.clearProviderCache).toHaveBeenCalledWith({ providerId: 'one' });
        expect(removeEntry).toHaveBeenCalledTimes(1);
        const name = createHash('sha256').update('cover_v2_online:one:2').digest('hex') + '.bin';
        expect(removeEntry).toHaveBeenCalledWith(name);
        for (const key of removed) expect(await readCacheEntry(key), key).toBeNull();
        for (const key of kept) expect(await readCacheEntry(key), key).not.toBeNull();
        expect(await appDatabase.session.get('settings')).toBe('test');
    });

    it('未知平台和原生失败都不能触发网页删除', async () => {
        await putCacheEntry('cover_online:one:1', descriptor);
        for (const id of ['', 'one:1', 'unknown']) await expect(clearProviderCache(id)).rejects.toThrow();
        expect(native.clearProviderCache).not.toHaveBeenCalled();
        native.clearProviderCache.mockRejectedValueOnce(new Error('native'));
        await expect(clearProviderCache('one')).rejects.toThrow('native');
        expect(removeEntry).not.toHaveBeenCalled();
        expect(await readCacheEntry('cover_online:one:1')).toEqual(descriptor);
    });

    it('OPFS 权限错误保留描述符并向上报告，文件已不存在时允许继续清理', async () => {
        const failure = new DOMException('denied', 'NotAllowedError');
        await putCacheEntry('cover_online:one:1', descriptor);
        removeEntry.mockRejectedValueOnce(failure);
        await expect(clearProviderCache('one')).rejects.toBe(failure);
        expect(await readCacheEntry('cover_online:one:1')).toEqual(descriptor);
        removeEntry.mockRejectedValueOnce(new DOMException('missing', 'NotFoundError'));
        await clearProviderCache('one');
        expect(await readCacheEntry('cover_online:one:1')).toBeNull();
    });

    it('旧内核暂时无法访问 OPFS 时，保留文件的唯一平台索引', async () => {
        vi.stubGlobal('navigator', {});
        await putCacheEntry('cover_online:one:1', descriptor);
        await expect(clearProviderCache('one')).rejects.toThrow('OPFS');
        expect(await readCacheEntry('cover_online:one:1')).toEqual(descriptor);
    });
});
