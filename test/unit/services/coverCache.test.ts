import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getCachedCoverUrl, loadCachedOrFetchCover } from '@/services/coverCache';

// test/unit/services/coverCache.test.ts
// Verifies invalid persisted cover payloads degrade to cache misses and legacy Blobs migrate safely.

const mocks = vi.hoisted(() => ({
    getFromCache: vi.fn(),
    removeFromCache: vi.fn(),
    saveToCache: vi.fn(),
    readCoverAsset: vi.fn(),
    removeCoverAsset: vi.fn(),
    writeCoverAsset: vi.fn(),
}));

vi.mock('@/services/db', () => ({
    getFromCache: mocks.getFromCache,
    removeFromCache: mocks.removeFromCache,
    saveToCache: mocks.saveToCache,
}));
vi.mock('@/services/binaryAssetStore', () => ({
    clearCoverAssets: vi.fn(),
    getCoverAssetUsage: vi.fn(),
    readCoverAsset: mocks.readCoverAsset,
    removeCoverAsset: mocks.removeCoverAsset,
    writeCoverAsset: mocks.writeCoverAsset,
}));

describe('coverCache', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.getFromCache.mockResolvedValue(null);
        mocks.readCoverAsset.mockResolvedValue(null);
        vi.stubGlobal('fetch', vi.fn());
        vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:safe-cover');
    });

    it('deletes an invalid IndexedDB value without creating an object URL', async () => {
        mocks.getFromCache.mockResolvedValue({ size: 4, type: 'image/png' });

        await expect(getCachedCoverUrl('cover_local_bad')).resolves.toBeNull();

        expect(URL.createObjectURL).not.toHaveBeenCalled();
        expect(mocks.removeFromCache).toHaveBeenCalledWith('cover_local_bad');
        expect(mocks.removeCoverAsset).toHaveBeenCalledWith('cover_local_bad');
    });

    it('lazily migrates a valid legacy Blob before returning its object URL', async () => {
        const cover = new Blob(['cover'], { type: 'image/png' });
        const descriptor = {
            backend: 'opfs',
            mimeType: 'image/png',
            size: cover.size,
            updatedAt: 1,
        };
        mocks.getFromCache.mockResolvedValue(cover);
        mocks.writeCoverAsset.mockResolvedValue(descriptor);

        await expect(getCachedCoverUrl('cover_local_valid')).resolves.toBe('blob:safe-cover');

        expect(mocks.writeCoverAsset).toHaveBeenCalledWith('cover_local_valid', cover);
        expect(mocks.saveToCache).toHaveBeenCalledWith('cover_local_valid', descriptor);
        expect(URL.createObjectURL).toHaveBeenCalledWith(cover);
    });

    it('keeps a valid legacy Blob when migration to the file store fails', async () => {
        const cover = new Blob(['cover'], { type: 'image/png' });
        mocks.getFromCache.mockResolvedValue(cover);
        mocks.writeCoverAsset.mockRejectedValue(new Error('disk full'));

        await expect(getCachedCoverUrl('cover_local_legacy')).resolves.toBe('blob:safe-cover');

        expect(mocks.removeFromCache).not.toHaveBeenCalled();
        expect(mocks.saveToCache).not.toHaveBeenCalled();
    });

    it('persists a downloaded Blob in IndexedDB when the file store is unavailable', async () => {
        const cover = new Blob(['cover'], { type: 'image/jpeg' });
        vi.mocked(fetch).mockResolvedValue(new Response(cover, {
            status: 200,
            headers: { 'Content-Type': 'image/jpeg' },
        }));
        mocks.writeCoverAsset.mockRejectedValue(new Error('disk full'));

        await expect(loadCachedOrFetchCover('cover_local_session', 'https://example.com/cover.jpg'))
            .resolves.toBe('blob:safe-cover');
        expect(mocks.saveToCache).toHaveBeenCalledWith('cover_local_session', cover);
        expect(URL.createObjectURL).toHaveBeenCalled();
    });

    it('shares in-flight bytes but returns independently owned URLs to duplicate cover cards', async () => {
        const cover = new Blob(['same-cover'], { type: 'image/jpeg' });
        let finish!: (value: Response) => void;
        vi.mocked(fetch).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
        vi.mocked(URL.createObjectURL).mockReturnValueOnce('blob:one').mockReturnValueOnce('blob:two');
        const first = loadCachedOrFetchCover('shared_cover', 'https://img.test/same.jpg');
        const second = loadCachedOrFetchCover('shared_cover', 'https://img.test/same.jpg');
        await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
        finish(new Response(cover, { status: 200, headers: { 'Content-Type': 'image/jpeg' } }));
        await expect(Promise.all([first, second])).resolves.toEqual(['blob:one', 'blob:two']);
        expect(mocks.saveToCache).toHaveBeenCalledTimes(1);
    });
});
