import { removeCoverAsset } from '../services/binaryAssetStore';
import { isStoredCoverDescriptor } from '../services/coverCache';
import { omni } from '../services/onlineMusic/omni';
import { readCacheEntriesByKey, removeCacheEntries } from '../services/repositories/cacheRepository';
import { getEntrySize } from '../services/repositories/cacheUsage';
import type { OnlineProviderId } from '../types/onlineMusic';
import { FoliaCar } from './nativeBridge';

// 车机设置只按在线歌曲的完整来源键归属资源，旧数字键、图库共用网址和本地歌曲不参与。
export type ProviderCacheUsage = { media: number; cover: number; lyrics: number };

const resourceKey = /^(audio|audioLevel|replayGain|cover|cover_v2|lyric)_(online:([a-zA-Z0-9_-]+):\S+)$/;

/** 歌词旁存含用户导入的歌词及手动匹配选择，连同旧标题一起排除。 */
const readProviderEntries = (providers: Set<string>) => readCacheEntriesByKey(key => {
    const match = resourceKey.exec(key);
    if (!match || !providers.has(match[3])) return false;
    return match[1] !== 'lyric' || (!key.endsWith('_state') && !key.endsWith('_meta'));
}, ['media_cache', 'metadata_cache', 'api_cache']);

/** 原生分片和网页 Blob 按实际字节统计，其他记录沿用分类统计口径并加上 OPFS 文件大小。 */
export const getProviderCacheUsage = async (): Promise<Record<string, ProviderCacheUsage>> => {
    const providers = new Set(omni.getProviderSettings().map(provider => provider.providerId));
    const [native, entries] = await Promise.all([FoliaCar.getProviderCacheUsage(), readProviderEntries(providers)]);
    const usage: Record<string, ProviderCacheUsage> = Object.create(null);
    for (const id of providers) usage[id] = { media: native[id] ?? 0, cover: 0, lyrics: 0 };
    for (const entry of entries) {
        const [, kind, , id] = resourceKey.exec(entry.key)!;
        const size = getEntrySize(entry);
        if (kind === 'lyric') usage[id].lyrics += size;
        else if (kind.startsWith('cover')) {
            usage[id].cover += size;
            if (isStoredCoverDescriptor(entry.data) && entry.data.backend === 'opfs') usage[id].cover += entry.data.size;
        } else usage[id].media += size;
    }
    return usage;
};

/** 先由播放器确认当前和预备曲，定向删除封面文件成功后再移除网页缓存记录。 */
export const clearProviderCache = async (providerId: OnlineProviderId): Promise<void> => {
    if (!omni.getProviderSettings().some(provider => provider.providerId === providerId)) {
        throw new Error('未注册的音乐平台');
    }
    const entries = await readProviderEntries(new Set([providerId]));
    const { protectedSongs } = await FoliaCar.clearProviderCache({ providerId });
    const keys: string[] = [];
    for (const entry of entries) {
        const [, kind, song] = resourceKey.exec(entry.key)!;
        if (protectedSongs.includes(song)) continue;
        if (kind.startsWith('cover') && isStoredCoverDescriptor(entry.data) && entry.data.backend === 'opfs') {
            await removeCoverAsset(entry.key, true);
        }
        keys.push(entry.key);
    }
    await removeCacheEntries(keys);
    console.info('[ProviderCache] 已清理平台网页缓存', { providerId, removed: keys.length, protected: protectedSongs.length });
};
