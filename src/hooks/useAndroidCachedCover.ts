import { useEffect, useRef, useState } from 'react';
import { fetchCoverBlob, getCachedCoverUrl, loadCachedOrFetchCover, saveCoverBlob } from '../services/coverCache';
import { prepareLocalCollectionCoverImage } from '../services/localCollectionCoverSources';
import { createSafeObjectUrl } from '../utils/blobGuards';
import { getSizedCoverUrl } from '../utils/coverUrl';
import { getCachedSongCoverUrl } from '../services/onlineMusic/resourceCache';
import type { SongResult } from '../types';
import { isAndroidCar } from '../android/nativeBridge';
import { useSettingsModalStore } from '../stores/useSettingsModalStore';
import { useCarSettingsStore } from '../stores/useCarSettingsStore';
import { androidLibraryMoving } from '../stores/motionSignals';

// 车机可见封面共用可配置的加载通道；滚出视口就撤销排队任务和独占的 object URL。
const pendingCovers: Array<() => void> = [];
const readyCovers: Array<() => void> = [];
const movingWalls = new Map<object, ReturnType<typeof setTimeout>>();
let activeCovers = 0;
let coverPumpScheduled = false;
let thumbnailReported = false;
let thumbnailFailureReported = false;

/** 原图在途返回时也可能已开始拖动；缩图工作等待原有运动门控，取消时及时释放等待。 */
const waitForCoverIdle = (signal: AbortSignal): Promise<boolean> => {
    if (signal.aborted) return Promise.resolve(false);
    if (!androidLibraryMoving.get()) return Promise.resolve(true);
    return new Promise(resolve => {
        const finish = () => { stop(); signal.removeEventListener('abort', finish); resolve(!signal.aborted); };
        const stop = androidLibraryMoving.on('change', moving => { if (!moving) finish(); });
        signal.addEventListener('abort', finish, { once: true });
    });
};

/** 图库独立保留512px JPEG缩图；原图及歌曲封面缓存不覆盖，读旧缓存即可迁移，不重新下载。 */
const readGalleryCover = async (url: string, signal: AbortSignal, track?: SongResult): Promise<string | null> => {
    const canResize = typeof createImageBitmap === 'function' && typeof document !== 'undefined';
    const key = `cover_android_grid_thumb512_v1_${url}`;
    if (canResize) {
        const thumbnail = await getCachedCoverUrl(key).catch(error => {
            if (!thumbnailFailureReported) {
                thumbnailFailureReported = true;
                console.warn('[AndroidCoverGrid] 缩图缓存读取失败，重用原封面', { stage: 'thumbnail-read', kind: error instanceof Error ? error.name : 'unknown' });
            }
            return null;
        });
        if (thumbnail) return thumbnail;
    }
    if (signal.aborted) return null;
    const cached = track ? await getCachedSongCoverUrl(track) : null;
    const source = cached ?? (signal.aborted ? null : await loadCachedOrFetchCover(`cover_android_grid_${url}`, url, false));
    if (!source || !canResize) return source;
    let keepSource = false;
    try {
        if (!await waitForCoverIdle(signal) || signal.aborted) return null;
        const original = await fetchCoverBlob(source);
        // 当前只验证JPEG；动画及其他格式继续原样交付，避免改变封面内容。
        if (original.type.split(';')[0].trim() !== 'image/jpeg') { keepSource = true; return source; }
        if (!await waitForCoverIdle(signal) || signal.aborted) return null;
        const thumbnail = await prepareLocalCollectionCoverImage(original, 512);
        if (signal.aborted) return null;
        await saveCoverBlob(key, thumbnail);
        if (signal.aborted) return null;
        if (thumbnail !== original && !thumbnailReported) {
            thumbnailReported = true;
            console.info('[AndroidCoverGrid] 已缓存图库轻量封面', { maxEdge: 512, originalBytes: original.size, thumbnailBytes: thumbnail.size });
        }
        const result = createSafeObjectUrl(thumbnail);
        if (!result) throw new Error('Thumbnail object URL is unavailable.');
        return result;
    } catch (error) {
        if (signal.aborted) return null;
        keepSource = true;
        if (!thumbnailFailureReported) {
            thumbnailFailureReported = true;
            // 图片地址可能含签名，只记录固定阶段和错误类型，不记录来源或完整异常文本。
            console.warn('[AndroidCoverGrid] 缩图失败，沿用原封面', { stage: 'thumbnail', kind: error instanceof Error ? error.name : 'unknown' });
        }
        return source;
    } finally {
        if (!keepSource && source.startsWith('blob:')) URL.revokeObjectURL(source);
    }
};

/** 并发按本机设置补位，每帧仍最多交付／启动两张，防止缓存命中形成连续微任务链。 */
const scheduleCoverPump = () => {
    if (coverPumpScheduled || androidLibraryMoving.get()) return;
    const concurrency = useCarSettingsStore.getState().coverLoadConcurrency;
    if (!readyCovers.length && (!pendingCovers.length || activeCovers >= concurrency)) return;
    coverPumpScheduled = true;
    const pump = () => {
        coverPumpScheduled = false;
        if (androidLibraryMoving.get()) return;
        for (let delivered = 0; delivered < 2 && readyCovers.length; delivered += 1) readyCovers.shift()?.();
        // 调低不打断已有下载，后续槽位使用最新值；调高也不在单帧集中启动整批。
        const concurrency = useCarSettingsStore.getState().coverLoadConcurrency;
        for (let started = 0; started < 2 && activeCovers < concurrency && pendingCovers.length; started += 1) pendingCovers.shift()?.();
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
                return readGalleryCover(url, signal, track);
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
