import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { requestAndroidCachedCover } from '@/hooks/useAndroidCachedCover';
import { loadCachedOrFetchCover } from '@/services/coverCache';
import { getCachedSongCoverUrl } from '@/services/onlineMusic/resourceCache';
import type { SongResult } from '@/types';

// 验证车机封面队列上限和离屏取消，防止大歌单滚动后继续下载已卸载图片。
vi.mock('@/services/coverCache', () => ({ loadCachedOrFetchCover: vi.fn() }));
vi.mock('@/services/onlineMusic/resourceCache', () => ({ getCachedSongCoverUrl: vi.fn().mockResolvedValue(null) }));
let finish: Array<(url: string) => void> = [];
let controllers: AbortController[] = [];
beforeEach(() => { vi.useFakeTimers(); finish = []; controllers = []; });
afterEach(async () => {
    controllers.forEach(controller => controller.abort()); finish.forEach(resolve => resolve('blob:cleanup'));
    await vi.advanceTimersByTimeAsync(32); vi.useRealTimers(); vi.clearAllMocks();
});

describe('Android gallery covers', () => {
    it('uses two loading slots and discards queued requests after their card leaves the viewport', async () => {
        vi.mocked(loadCachedOrFetchCover).mockImplementation(() => new Promise(resolve => finish.push(resolve)));
        controllers = Array.from({ length: 5 }, () => new AbortController());
        const requests = controllers.map((controller, index) => requestAndroidCachedCover(`https://img.test/${index}.jpg`, controller.signal));

        await vi.advanceTimersByTimeAsync(16);
        expect(loadCachedOrFetchCover).toHaveBeenCalledTimes(2);
        expect(loadCachedOrFetchCover).toHaveBeenCalledWith('cover_android_grid_https://img.test/0.jpg', 'https://img.test/0.jpg', false);
        controllers[3].abort();
        await expect(requests[3]).resolves.toBeNull();
        finish[0]('blob:first');
        await vi.advanceTimersByTimeAsync(16);
        await requests[0];
        expect(loadCachedOrFetchCover).toHaveBeenCalledTimes(3);
        finish[1]('blob:second');
        await vi.advanceTimersByTimeAsync(16);
        await requests[1];
        expect(loadCachedOrFetchCover).toHaveBeenCalledTimes(4);
        expect(loadCachedOrFetchCover).not.toHaveBeenCalledWith(expect.anything(), 'https://img.test/3.jpg', expect.anything());
        finish[2]('blob:third');
        finish[3]('blob:fifth');
        await vi.advanceTimersByTimeAsync(16);
        await Promise.all(requests);
    });

    it('discards already cancelled sources and delivers local images without downloading', async () => {
        vi.mocked(loadCachedOrFetchCover).mockClear();
        const controller = new AbortController();
        controller.abort();
        await expect(requestAndroidCachedCover('https://img.test/old.jpg', controller.signal)).resolves.toBeNull();
        const local = requestAndroidCachedCover('blob:local-cover', new AbortController().signal);
        await vi.advanceTimersByTimeAsync(32);
        await expect(local).resolves.toBe('blob:local-cover');
        expect(loadCachedOrFetchCover).not.toHaveBeenCalled();
    });

    it('reuses the existing song artwork cache before requesting a gallery thumbnail', async () => {
        vi.mocked(loadCachedOrFetchCover).mockClear();
        vi.mocked(getCachedSongCoverUrl).mockResolvedValueOnce('blob:offline-song-cover');
        const track = { id: 123, name: 'Cached track' } as SongResult;
        const request = requestAndroidCachedCover('https://img.test/song.jpg', new AbortController().signal, track);
        await vi.advanceTimersByTimeAsync(32);
        await expect(request).resolves.toBe('blob:offline-song-cover');
        expect(getCachedSongCoverUrl).toHaveBeenCalledWith(track);
        expect(loadCachedOrFetchCover).not.toHaveBeenCalled();
    });
});
