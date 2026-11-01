import { afterEach, describe, expect, it, vi } from 'vitest';
import { readCoverAsset } from '@/services/binaryAssetStore';

// test/unit/services/binaryAssetStore.test.ts
// Verifies malformed Electron file-cache payloads are removed instead of reaching object URL consumers.

describe('binaryAssetStore', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('deletes an Electron cover payload with an invalid MIME descriptor', async () => {
        const removeCoverCache = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal('window', {
            electron: {
                getCoverCache: vi.fn().mockResolvedValue({
                    found: true,
                    data: new Uint8Array([1, 2, 3]),
                    mimeType: 'application/json',
                }),
                saveCoverCache: vi.fn(),
                removeCoverCache,
            },
        });

        await expect(readCoverAsset('cover_local_bad')).resolves.toBeNull();
        expect(removeCoverCache).toHaveBeenCalledWith('cover_local_bad');
    });

    it('restores the image MIME descriptor when OPFS infers octet-stream from its .bin filename', async () => {
        const storedFile = new Blob(['cached-image'], { type: 'application/octet-stream' });
        const removeEntry = vi.fn();
        const coverDirectory = { getFileHandle: vi.fn().mockResolvedValue({ getFile: async () => storedFile }), removeEntry };
        const cacheDirectory = { getDirectoryHandle: async () => coverDirectory };
        vi.stubGlobal('navigator', { storage: { getDirectory: async () => ({ getDirectoryHandle: async () => cacheDirectory }) } });

        const cached = await readCoverAsset('cover_android_grid_same', 'image/png');

        expect(cached).toBeInstanceOf(Blob);
        expect(cached?.type).toBe('image/png');
        expect(await cached?.text()).toBe('cached-image');
        expect(removeEntry).not.toHaveBeenCalled();
    });

    it('still deletes a non-image OPFS payload without a valid image descriptor', async () => {
        const storedFile = new Blob(['invalid'], { type: 'application/octet-stream' });
        const removeEntry = vi.fn().mockResolvedValue(undefined);
        const coverDirectory = { getFileHandle: vi.fn().mockResolvedValue({ getFile: async () => storedFile }), removeEntry };
        const cacheDirectory = { getDirectoryHandle: async () => coverDirectory };
        vi.stubGlobal('navigator', { storage: { getDirectory: async () => ({ getDirectoryHandle: async () => cacheDirectory }) } });

        await expect(readCoverAsset('cover_android_grid_invalid', 'application/json')).resolves.toBeNull();
        expect(removeEntry).toHaveBeenCalledOnce();
    });
});
