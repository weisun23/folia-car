// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { prepareLocalCollectionCoverImage } from '@/services/localCollectionCoverSources';

// 保留原本1024px默认值，只让图库显式请求512px；每次解码结束都必须释放Bitmap。
vi.mock('@/services/db', () => ({ getDirHandles: vi.fn() }));
vi.mock('@/services/coverCache', () => ({ fetchCoverBlob: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
it('图库正方形JPEG在解码时直接缩小，避免先形成3000px的GPU纹理', async () => {
    // 最小SOF2尺寸头；本例仅验证解码参数，像素解码由边界替身完成。
    const source = new Blob([new Uint8Array([255, 216, 255, 194, 0, 11, 8, 11, 184, 11, 184, 1, 1, 17, 0, 255, 217])], { type: 'image/jpeg' });
    const decode = vi.fn(async (_source: Blob, options?: ImageBitmapOptions) => ({ width: options?.resizeWidth ?? 3000, height: options?.resizeHeight ?? 3000, close: vi.fn() }));
    vi.stubGlobal('createImageBitmap', decode);
    vi.spyOn(document, 'createElement').mockImplementation(() => ({ width: 0, height: 0, getContext: () => ({ drawImage: vi.fn() }),
        toBlob: (callback: BlobCallback) => callback(new Blob(['thumbnail'], { type: 'image/webp' })),
    }) as never); // 仅替换canvas；Electron为createElement扩展的webview重载不参与本测试。
    const result = await prepareLocalCollectionCoverImage(source, 512);
    expect(decode).toHaveBeenCalledWith(source, expect.objectContaining({ resizeWidth: 512, resizeHeight: 512 }));
    expect(result).not.toBe(source);
});
it('已有300px JPEG不再次解码；声明支持但忽略缩放参数的内核交回原图路径', async () => {
    const decode = vi.fn(async () => ({ width: 3000, height: 3000, close: vi.fn() }));
    vi.stubGlobal('createImageBitmap', decode);
    const small = new Blob([new Uint8Array([255, 216, 255, 192, 0, 11, 8, 1, 44, 1, 44, 1, 1, 17, 0, 255, 217])], { type: 'image/jpeg' });
    await expect(prepareLocalCollectionCoverImage(small, 512)).resolves.toBe(small);
    expect(decode).not.toHaveBeenCalled();
    const large = new Blob([new Uint8Array([255, 216, 255, 192, 0, 11, 8, 11, 184, 11, 184, 1, 1, 17, 0, 255, 217])], { type: 'image/jpeg' });
    await expect(prepareLocalCollectionCoverImage(large, 512)).rejects.toThrow('scaled decoding');
    expect((await decode.mock.results[0].value).close).toHaveBeenCalledOnce();
});
it('默认集合封面仍为1024，图库显式限制为512且保留长宽比', async () => {
    const closed: ReturnType<typeof vi.fn>[] = [];
    vi.stubGlobal('createImageBitmap', vi.fn(async () => {
        const close = vi.fn(); closed.push(close); return { width: 3000, height: 1500, close };
    }));
    const dimensions: number[][] = [];
    const canvases: Array<{ width: number; height: number }> = [];
    vi.spyOn(document, 'createElement').mockImplementation(() => {
        const canvas = { width: 0, height: 0, getContext: () => ({ drawImage: vi.fn() }), toBlob: (callback: BlobCallback) => {
            dimensions.push([canvas.width, canvas.height]); callback(new Blob(['thumbnail'], { type: 'image/webp' }));
        } };
        canvases.push(canvas);
        return canvas as never;
    });
    const source = new Blob(['png'], { type: 'image/png' });
    await prepareLocalCollectionCoverImage(source);
    await prepareLocalCollectionCoverImage(source, 512);
    expect(dimensions).toEqual([[1024, 512], [512, 256]]);
    expect(closed.every(close => close.mock.calls.length === 1)).toBe(true);
    expect(canvases.every(canvas => canvas.width === 0 && canvas.height === 0)).toBe(true);
});

it.each([
    [255, 216, 255, 224, 0, 1, 0, 0],
    [255, 216, 255, 192, 0, 11, 8, 5, 220, 11, 184, 1, 1, 17, 0, 255, 217],
])('图库不对损坏尺寸头或未验证的JPEG比例分配完整像素', async (...bytes) => {
    const decode = vi.fn(); vi.stubGlobal('createImageBitmap', decode);
    const source = new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' });
    await expect(prepareLocalCollectionCoverImage(source, 512)).rejects.toThrow('dimensions');
    expect(decode).not.toHaveBeenCalled();
});
