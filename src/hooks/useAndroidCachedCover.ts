import { useEffect, useRef, useState } from 'react';
import { loadCachedOrFetchCover } from '../services/coverCache';
import { getSizedCoverUrl } from '../utils/coverUrl';
import { getCachedSongCoverUrl } from '../services/onlineMusic/resourceCache';
import type { SongResult } from '../types';
import { isAndroidCar } from '../android/nativeBridge';
import { useSettingsModalStore } from '../stores/useSettingsModalStore';
import { androidLibraryMoving } from '../stores/motionSignals';

// 车机可见封面共用两条加载通道；滚出视口就撤销排队任务和独占的 object URL。
const pendingCovers: Array<() => void> = [];
const readyCovers: Array<() => void> = [];
const movingWalls = new Map<object, ReturnType<typeof setTimeout>>();
let activeCovers = 0;
let coverPumpScheduled = false;

/** 每帧最多交付两张并补两个加载槽，缓存命中也不能形成连续的 React/解码微任务链。 */
const scheduleCoverPump = () => {
    if (coverPumpScheduled || androidLibraryMoving.get() || (!readyCovers.length && (!pendingCovers.length || activeCovers >= 2))) return;
    coverPumpScheduled = true;
    const pump = () => {
        coverPumpScheduled = false;
        if (androidLibraryMoving.get()) return;
        for (let delivered = 0; delivered < 2 && readyCovers.length; delivered += 1) readyCovers.shift()?.();
        for (let started = 0; started < 2 && activeCovers < 2 && pendingCovers.length; started += 1) pendingCovers.shift()?.();
        scheduleCoverPump();
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(pump);
    else setTimeout(pump, 16);
};

/** 当前墙卸载或隐藏时只释放自己的门控，不能解除另一面仍在运动的墙。 */
export const releaseAndroidLibraryMotion = (owner: object): void => {
    const timeout = movingWalls.get(owner);
    if (timeout !== undefined) clearTimeout(timeout);
    movingWalls.delete(owner);
    if (movingWalls.size || !androidLibraryMoving.get()) return;
    androidLibraryMoving.set(false);
    scheduleCoverPump();
};

/** 实际平移（含惯性、滚轮及程序定位）持续刷新停稳时间，不写逐帧 React 状态。 */
export const markAndroidLibraryMotion = (owner: object): void => {
    const timeout = movingWalls.get(owner);
    if (timeout !== undefined) clearTimeout(timeout);
    movingWalls.set(owner, setTimeout(() => releaseAndroidLibraryMotion(owner), 200));
    if (!androidLibraryMoving.get()) androidLibraryMoving.set(true);
};

/** 队列只接收已挂载卡片，信号取消后不再启动离屏下载。 */
export const requestAndroidCachedCover = (url: string, signal: AbortSignal, track?: SongResult): Promise<string | null> => {
    if (signal.aborted) return Promise.resolve(null);
    return new Promise(resolve => {
        let result: string | null = null;
        let settled = false;
        const discardResult = () => {
            if (result?.startsWith('blob:') && result !== url) URL.revokeObjectURL(result);
            result = null;
        };
        const deliver = () => {
            signal.removeEventListener('abort', cancel);
            settled = true;
            resolve(result);
            result = null;
        };
        const cancel = () => {
            const index = pendingCovers.indexOf(run);
            if (index >= 0) pendingCovers.splice(index, 1);
            const readyIndex = readyCovers.indexOf(deliver);
            if (readyIndex >= 0) readyCovers.splice(readyIndex, 1);
            discardResult();
            settled = true;
            resolve(null);
        };
        const run = () => {
            if (signal.aborted) { cancel(); return; }
            activeCovers += 1;
            // 不回退成 img 直连，保证请求失败也不会绕过并发上限。
            // 已播放/离线歌曲沿用现有 provider-aware 封面缓存，图库缩略图只在未命中时补充。
            void (async () => {
                // 本地源同样需要停稳后才能交给 img 解码，原始 blob 的所有权仍归调用方。
                if (!/^https?:/i.test(url)) return url;
                const cached = track ? await getCachedSongCoverUrl(track) : null;
                if (cached) return cached;
                return signal.aborted ? null : await loadCachedOrFetchCover(`cover_android_grid_${url}`, url, false);
            })().then(value => {
                result = value;
                if (settled || signal.aborted) { discardResult(); return; }
                readyCovers.push(deliver);
            }, error => {
                console.warn('[AndroidCoverGrid] Failed to read cached artwork:', error);
                signal.removeEventListener('abort', cancel);
                settled = true;
                resolve(null);
            }).finally(() => {
                activeCovers -= 1;
                scheduleCoverPump();
            });
        };
        signal.addEventListener('abort', cancel, { once: true });
        pendingCovers.push(run);
        scheduleCoverPump();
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
