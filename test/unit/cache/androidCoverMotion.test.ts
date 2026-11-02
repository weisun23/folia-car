import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// 验证实际运动门控和帧间小批补图，阻止缓存微任务链与本地图片在拖动中集中交付。
const cache = vi.hoisted(() => ({ loadCachedOrFetchCover: vi.fn(), getCachedSongCoverUrl: vi.fn() }));
vi.mock('@/services/coverCache', () => ({ loadCachedOrFetchCover: cache.loadCachedOrFetchCover }));
vi.mock('@/services/onlineMusic/resourceCache', () => ({ getCachedSongCoverUrl: cache.getCachedSongCoverUrl }));
vi.mock('@/android/nativeBridge', () => ({ isAndroidCar: () => true }));
vi.mock('@/stores/useSettingsModalStore', () => ({ useSettingsModalStore: vi.fn() }));
let controllers: AbortController[] = [];
let pendingIo: Array<(url: string) => void> = [];
const requestSignal = () => { const controller = new AbortController(); controllers.push(controller); return controller; };

beforeEach(() => {
    vi.resetModules(); vi.useFakeTimers();
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => setTimeout(() => callback(performance.now()), 16));
    vi.stubGlobal('cancelAnimationFrame', (id: ReturnType<typeof setTimeout>) => clearTimeout(id));
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    cache.loadCachedOrFetchCover.mockReset().mockResolvedValue('blob:cached');
    cache.getCachedSongCoverUrl.mockReset().mockResolvedValue(null);
    controllers = []; pendingIo = [];
});
afterEach(async () => {
    controllers.forEach(controller => controller.abort());
    pendingIo.forEach(finish => finish('blob:cleanup'));
    await vi.advanceTimersByTimeAsync(0);
    vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks();
});

describe('Android 拖动优先补图', () => {
    it('50 个缓存命中按帧交付，不能由微任务一口气更新所有图片', async () => {
        const { requestAndroidCachedCover } = await import('@/hooks/useAndroidCachedCover');
        const delivered: string[] = [];
        const requests = Array.from({ length: 50 }, (_, index) => requestAndroidCachedCover(`https://cover.test/${index}`, requestSignal().signal).then(url => { if (url) delivered.push(url); }));
        await vi.advanceTimersByTimeAsync(0);
        expect(delivered).toHaveLength(0);
        await vi.advanceTimersByTimeAsync(16);
        expect(cache.loadCachedOrFetchCover).toHaveBeenCalledTimes(2);
        expect(delivered.length).toBeLessThanOrEqual(2);
        await vi.advanceTimersByTimeAsync(16);
        expect(delivered).toHaveLength(2);
        await vi.advanceTimersByTimeAsync(1000);
        await Promise.all(requests);
        expect(delivered).toHaveLength(50);
    });

    it('惯性持续位移会延后放行，多个墙各自释放不能提前解除另一面墙的门控', async () => {
        const queue = await import('@/hooks/useAndroidCachedCover');
        const { androidLibraryMoving } = await import('@/stores/motionSignals');
        const firstWall = {}, secondWall = {};
        const changes: boolean[] = [];
        const unsubscribe = androidLibraryMoving.on('change', moving => changes.push(moving));
        queue.markAndroidLibraryMotion(firstWall);
        const result = queue.requestAndroidCachedCover('https://cover.test/moving', requestSignal().signal);
        await vi.advanceTimersByTimeAsync(150);
        queue.markAndroidLibraryMotion(firstWall);
        queue.markAndroidLibraryMotion(secondWall);
        queue.releaseAndroidLibraryMotion(firstWall);
        await vi.advanceTimersByTimeAsync(199);
        expect(androidLibraryMoving.get()).toBe(true);
        expect(cache.loadCachedOrFetchCover).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(androidLibraryMoving.get()).toBe(false);
        await vi.advanceTimersByTimeAsync(32);
        await expect(result).resolves.toBe('blob:cached');
        expect(changes).toEqual([true, false]);
        unsubscribe();
    });

    it('拖动期间已启动 IO 可写完缓存，但不展示或补位；待交付被取消后释放独占 blob', async () => {
        const queue = await import('@/hooks/useAndroidCachedCover');
        cache.loadCachedOrFetchCover.mockImplementation(() => new Promise(resolve => pendingIo.push(resolve)));
        const first = requestSignal(), second = requestSignal();
        const delivered: Array<string | null> = [];
        const firstRequest = queue.requestAndroidCachedCover('https://cover.test/first', first.signal).then(url => { delivered.push(url); return url; });
        const secondRequest = queue.requestAndroidCachedCover('https://cover.test/second', second.signal);
        const thirdRequest = queue.requestAndroidCachedCover('https://cover.test/third', requestSignal().signal);
        await vi.advanceTimersByTimeAsync(16);
        const owner = {};
        queue.markAndroidLibraryMotion(owner);
        pendingIo[0]('blob:finished-during-drag'); pendingIo[1]('blob:cancelled-ready');
        await vi.advanceTimersByTimeAsync(16);
        expect(delivered).toEqual([]);
        expect(cache.loadCachedOrFetchCover).toHaveBeenCalledTimes(2);
        second.abort();
        await expect(secondRequest).resolves.toBeNull();
        expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:cancelled-ready');
        queue.releaseAndroidLibraryMotion(owner);
        await vi.advanceTimersByTimeAsync(16);
        await expect(firstRequest).resolves.toBe('blob:finished-during-drag');
        expect(cache.loadCachedOrFetchCover).toHaveBeenCalledTimes(3);
        pendingIo[2]('blob:third');
        await vi.advanceTimersByTimeAsync(16);
        await expect(thirdRequest).resolves.toBe('blob:third');
    });

    it.each(['data:image/png;base64,AA==', 'blob:local-cover', 'https://localhost/_capacitor_file_/cover.jpg'])('本地源 %s 也延后交付且取消不会释放调用者持有的源', async url => {
        const queue = await import('@/hooks/useAndroidCachedCover');
        const owner = {};
        queue.markAndroidLibraryMotion(owner);
        const controller = requestSignal();
        const delivered: Array<string | null> = [];
        const result = queue.requestAndroidCachedCover(url, controller.signal).then(value => { delivered.push(value); return value; });
        await vi.advanceTimersByTimeAsync(100);
        expect(delivered).toEqual([]);
        controller.abort();
        await expect(result).resolves.toBeNull();
        expect(URL.revokeObjectURL).not.toHaveBeenCalledWith(url);
        queue.releaseAndroidLibraryMotion(owner);
    });

    it('离屏排队和在途取消不会启动旧下载或泄漏迟到的独占 URL', async () => {
        const queue = await import('@/hooks/useAndroidCachedCover');
        cache.loadCachedOrFetchCover.mockImplementation(() => new Promise(resolve => pendingIo.push(resolve)));
        const first = requestSignal(), second = requestSignal(), old = requestSignal();
        const requests = [queue.requestAndroidCachedCover('https://cover.test/first', first.signal), queue.requestAndroidCachedCover('https://cover.test/second', second.signal), queue.requestAndroidCachedCover('https://cover.test/old', old.signal)];
        await vi.advanceTimersByTimeAsync(16);
        old.abort(); first.abort(); second.abort();
        await expect(Promise.all(requests)).resolves.toEqual([null, null, null]);
        pendingIo[0]('blob:late-first'); pendingIo[1]('blob:late-second');
        await vi.advanceTimersByTimeAsync(32);
        expect(cache.loadCachedOrFetchCover).toHaveBeenCalledTimes(2);
        expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:late-first');
        expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:late-second');
    });
});
