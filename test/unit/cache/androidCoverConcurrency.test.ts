// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// 使用真实车机设置与封面队列，阻塞磁盘读取以精确观察并发与逐帧交付。
const cache = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock('@/services/coverCache', () => ({ loadCachedOrFetchCover: cache.load }));
vi.mock('@/services/onlineMusic/resourceCache', () => ({ getCachedSongCoverUrl: vi.fn() }));
vi.mock('@/services/localCollectionCoverSources', () => ({ prepareLocalCollectionCoverImage: vi.fn() }));
vi.mock('@/stores/useSettingsModalStore', () => ({ useSettingsModalStore: vi.fn() }));
vi.mock('@/stores/useAudioSettingsStore', () => ({ useAudioSettingsStore: {} }));
vi.mock('@/android/nativeBridge', () => ({ FoliaCar: {}, isAndroidCar: () => true }));
let controllers: AbortController[], finish: Array<(url: string) => void>;
beforeEach(() => {
    vi.resetModules(); vi.useFakeTimers(); localStorage.clear(); controllers = []; finish = [];
    vi.stubGlobal('createImageBitmap', undefined);
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => setTimeout(() => callback(performance.now()), 16));
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
    cache.load.mockReset().mockImplementation(() => new Promise(resolve => finish.push(resolve)));
});
afterEach(async () => {
    controllers.forEach(controller => controller.abort()); finish.forEach(resolve => resolve('blob:cleanup'));
    await vi.advanceTimersByTimeAsync(32); vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks();
});
const requestMany = async (count: number) => {
    const { requestAndroidCachedCover } = await import('@/hooks/useAndroidCachedCover');
    return { requests: Array.from({ length: count }, (_, index) => {
        const controller = new AbortController(); controllers.push(controller);
        return requestAndroidCachedCover(`https://cover.test/${index}`, controller.signal);
    }) };
};

describe('可配置的 Android 封面并发', () => {
    it('默认仍为 2，保存后重新加载设置也保留选择', async () => {
        const { useCarSettingsStore } = await import('@/stores/useCarSettingsStore');
        expect(useCarSettingsStore.getState().coverLoadConcurrency).toBe(2);
        useCarSettingsStore.getState().setCoverLoadConcurrency(6);
        expect(localStorage.getItem('car_cover_load_concurrency')).toBe('6');
        vi.resetModules();
        const reopened = await import('@/stores/useCarSettingsStore');
        expect(reopened.useCarSettingsStore.getState().coverLoadConcurrency).toBe(6);
    });

    it.each([['bad', 2], ['0', 1], ['99', 16], ['3.5', 4]])('恢复存储值 %s 时限制为 %s', async (stored, expected) => {
        localStorage.setItem('car_cover_load_concurrency', stored);
        const { useCarSettingsStore } = await import('@/stores/useCarSettingsStore');
        expect(useCarSettingsStore.getState().coverLoadConcurrency).toBe(expected);
    });

    it.each([1, 2, 4, 16])('并发设为 %s 时，在途加载不超过该上限', async count => {
        const { useCarSettingsStore } = await import('@/stores/useCarSettingsStore');
        useCarSettingsStore.setState({ coverLoadConcurrency: count });
        await requestMany(20); await vi.advanceTimersByTimeAsync(160);
        expect(cache.load).toHaveBeenCalledTimes(count);
    });

    it('调低并发时保留在途任务，完成后才按新上限启动；调高也在下一次补位生效', async () => {
        const { useCarSettingsStore } = await import('@/stores/useCarSettingsStore');
        const settings = useCarSettingsStore.getState(); settings.setCoverLoadConcurrency(4);
        await requestMany(20); await vi.advanceTimersByTimeAsync(32);
        expect(cache.load).toHaveBeenCalledTimes(4);
        settings.setCoverLoadConcurrency(1); finish[0]('blob:first'); await vi.advanceTimersByTimeAsync(32);
        expect(cache.load).toHaveBeenCalledTimes(4);
        finish[1]('blob:second'); finish[2]('blob:third'); finish[3]('blob:fourth');
        await vi.advanceTimersByTimeAsync(32); expect(cache.load).toHaveBeenCalledTimes(5);
        settings.setCoverLoadConcurrency(8); finish[4]('blob:fifth'); await vi.advanceTimersByTimeAsync(96);
        expect(cache.load).toHaveBeenCalledTimes(13);
    });

    it.each([1, 16])('帧已排队但未执行时改为 %s，实际补位使用最新值', async count => {
        const { useCarSettingsStore } = await import('@/stores/useCarSettingsStore');
        await requestMany(20);
        useCarSettingsStore.getState().setCoverLoadConcurrency(count);
        await vi.advanceTimersByTimeAsync(160);
        expect(cache.load).toHaveBeenCalledTimes(count);
    });

    it('即使选择 16，每帧仍最多启动和交付两张缓存封面', async () => {
        const { useCarSettingsStore } = await import('@/stores/useCarSettingsStore');
        useCarSettingsStore.getState().setCoverLoadConcurrency(16);
        cache.load.mockResolvedValue('blob:cached');
        const { requests } = await requestMany(20); let delivered = 0;
        requests.forEach(request => { void request.then(() => { delivered++; }); });
        await vi.advanceTimersByTimeAsync(16); expect(delivered).toBe(0); expect(cache.load).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(16); expect(delivered).toBe(2); expect(cache.load).toHaveBeenCalledTimes(4);
        await vi.advanceTimersByTimeAsync(16); expect(delivered).toBe(4);
    });

    it.each([[-7, 1], [Infinity, 2], [NaN, 2], [44, 16]])('设置动作也将 %s 限制为 %s', async (value, expected) => {
        const { useCarSettingsStore } = await import('@/stores/useCarSettingsStore');
        useCarSettingsStore.getState().setCoverLoadConcurrency(value);
        expect(useCarSettingsStore.getState().coverLoadConcurrency).toBe(expected);
    });
});
