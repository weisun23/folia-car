import { useEffect, useState } from 'react';
import { loadCachedOrFetchCover } from '../services/coverCache';
import { getSizedCoverUrl } from '../utils/coverUrl';
import { getCachedSongCoverUrl } from '../services/onlineMusic/resourceCache';
import type { SongResult } from '../types';

// 车机可见封面共用两条加载通道；滚出视口就撤销排队任务和独占的 object URL。
const pendingCovers: Array<() => void> = [];
let activeCovers = 0;

/** 队列只接收已挂载卡片，信号取消后不再启动离屏下载。 */
export const requestAndroidCachedCover = (url: string, signal: AbortSignal, track?: SongResult): Promise<string | null> => {
    if (signal.aborted) return Promise.resolve(null);
    if (!/^https?:/i.test(url)) return Promise.resolve(url);
    return new Promise(resolve => {
        const cancel = () => {
            const index = pendingCovers.indexOf(run);
            if (index >= 0) pendingCovers.splice(index, 1);
            resolve(null);
        };
        const run = () => {
            signal.removeEventListener('abort', cancel);
            if (signal.aborted) { resolve(null); return; }
            activeCovers += 1;
            // 不回退成 img 直连，保证请求失败也不会绕过并发上限。
            // 已播放/离线歌曲沿用现有 provider-aware 封面缓存，图库缩略图只在未命中时补充。
            void (async () => {
                const cached = track ? await getCachedSongCoverUrl(track) : null;
                if (cached) return cached;
                return signal.aborted ? null : await loadCachedOrFetchCover(`cover_android_grid_${url}`, url, false);
            })().then(resolve, error => {
                console.warn('[AndroidCoverGrid] Failed to read cached artwork:', error);
                resolve(null);
            }).finally(() => {
                activeCovers -= 1;
                pendingCovers.shift()?.();
            });
        };
        signal.addEventListener('abort', cancel, { once: true });
        if (activeCovers < 2) run();
        else pendingCovers.push(run);
    });
};

/** 返回当前卡片的缩略封面；不维护整张歌单的 URL 或 data URL 集合。 */
export const useAndroidCachedCover = (coverUrl?: string, enabled = true, track?: SongResult): string | undefined => {
    const url = getSizedCoverUrl(coverUrl, 256);
    const [loaded, setLoaded] = useState<{ source: string; url: string } | null>(null);
    useEffect(() => {
        if (!enabled || !url) return;
        setLoaded(null);
        const controller = new AbortController();
        let ownedUrl: string | null = null;
        void requestAndroidCachedCover(url, controller.signal, track).then(result => {
            if (controller.signal.aborted) {
                if (result?.startsWith('blob:') && result !== url) URL.revokeObjectURL(result);
                return;
            }
            ownedUrl = result;
            if (result) setLoaded({ source: url, url: result });
        });
        return () => {
            controller.abort();
            if (ownedUrl?.startsWith('blob:') && ownedUrl !== url) URL.revokeObjectURL(ownedUrl);
        };
    }, [enabled, url, track]);
    return enabled && loaded?.source === url ? loaded.url : undefined;
};
