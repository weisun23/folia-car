import type { SongResult } from '../types';
import type { AudioQualityPreference } from '../types/onlineMusic';
import { getSongResourceCacheKey } from '../services/onlineMusic/resourceKeys';
import { FoliaCar } from './nativeBridge';
import type { NativePlaybackState } from './nativeBridge';

// Android 音频文件由原生缓存管理，JS 只保留来源映射和有限大小的传输块。
const blobSources = new Map<string, Promise<string>>();
const CHUNK_BYTES = 256 * 1024;
let restoredPlayback: NativePlaybackState | null = null;

/** 原生接管来源只消费一次；登录成功传 null，避免新账号接管尚未消费的旧来源。 */
export const rememberNativePlayback = (state: NativePlaybackState | null): void => { restoredPlayback = state; };
export const takeNativePlaybackSource = (song: SongResult, level?: AudioQualityPreference): string | null => {
    const state = restoredPlayback;
    restoredPlayback = null;
    return state?.context?.cacheKey === nativeSongCacheKey(song, level) && state.source ? state.source : null;
};

/** 音质参与缓存身份，签名 URL 变化不导致误用其他音质。 */
export const nativeSongCacheKey = (song: SongResult, level?: AudioQualityPreference): string => (
    `${getSongResourceCacheKey('audio', song)}:${level ?? 'high'}`
);

export const getAndroidCachedSongSource = async (song: SongResult, level?: AudioQualityPreference): Promise<string | null> => {
    const result = await FoliaCar.getCachedSource({ cacheKey: nativeSongCacheKey(song, level) });
    return result.complete ? result.source : null;
};

/** 仅已存在的 blob 音频需要分块落盘，网络和 SAF 音频直接交给原生按需读取。 */
export const resolveNativeAudioSource = async (source: string): Promise<string> => {
    if (!source.startsWith('blob:')) return source;
    const existing = blobSources.get(source);
    if (existing) return existing;
    const id = crypto.randomUUID();
    const pending = (async () => {
        const response = await fetch(source);
        if (!response.ok) throw new Error(`Cannot read audio blob (${response.status})`);
        const blob = await response.blob();
        if (blob.size === 0) throw new Error('Empty audio blob');
        let nativeSource = '';
        for (let offset = 0; offset < blob.size; offset += CHUNK_BYTES) {
            const chunk = new Uint8Array(await blob.slice(offset, offset + CHUNK_BYTES).arrayBuffer());
            let binary = '';
            for (let start = 0; start < chunk.length; start += 8192) binary += String.fromCharCode(...chunk.subarray(start, start + 8192));
            const result = await FoliaCar.writeAudioChunk({ id, data: btoa(binary), append: offset > 0, complete: offset + CHUNK_BYTES >= blob.size });
            nativeSource = result.source;
        }
        return nativeSource;
    })();
    blobSources.set(source, pending);
    // 有界映射；原生统一保护播放中的文件并清理超出预算的临时音频。
    if (blobSources.size > 8) blobSources.delete(blobSources.keys().next().value!);
    try { return await pending; }
    catch (error) { blobSources.delete(source); throw error; }
};
