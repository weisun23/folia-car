import { useEffect, useRef, useState } from 'react';
import { loadCachedOrFetchCover } from '../services/coverCache';
import { getSizedCoverUrl } from '../utils/coverUrl';
import { getCachedSongCoverUrl } from '../services/onlineMusic/resourceCache';
import type { SongResult } from '../types';
import { isAndroidCar } from '../android/nativeBridge';
import { useSettingsModalStore } from '../stores/useSettingsModalStore';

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
export const useAndroidCachedCover = (coverUrl?: string, enabled = true, track?: SongResult, paused = false): string | undefined => {
    const url = getSizedCoverUrl(coverUrl, 256);
    const [loaded, setLoaded] = useState<{ source: string; url: string } | null>(null);
    const ownedCoverRef = useRef<{ source: string; url: string } | null>(null);
    const isSettingsPageOpen = useSettingsModalStore(state => isAndroidCar() && state.settingsModalState.isOpen);
    // 设置的可见性不能决定已加载封面的寿命；仅源改变或卡片卸载才释放独占URL。
    useEffect(() => {
        setLoaded(null);
        return () => {
            const owned = ownedCoverRef.current;
            if (owned?.url.startsWith('blob:') && owned.url !== owned.source) URL.revokeObjectURL(owned.url);
            ownedCoverRef.current = null;
        };
    }, [url]);
    useEffect(() => {
        // 隐藏页面只取消等待中的任务，已经持有的图片及 URL 保留到源改变或卡片卸载。
        if (!enabled || paused || isSettingsPageOpen || !url || ownedCoverRef.current?.source === url) return;
        const controller = new AbortController();
        void requestAndroidCachedCover(url, controller.signal, track).then(result => {
            if (controller.signal.aborted) {
                if (result?.startsWith('blob:') && result !== url) URL.revokeObjectURL(result);
                return;
            }
            if (result) {
                const cover = { source: url, url: result };
                ownedCoverRef.current = cover;
                setLoaded(cover);
            }
        });
        // 取消待启动下载；已经完成的封面原地保留，返回不触发重新解码/网络请求。
        return () => controller.abort();
    }, [enabled, paused, isSettingsPageOpen, url, track]);
    return enabled && loaded?.source === url ? loaded.url : undefined;
};
