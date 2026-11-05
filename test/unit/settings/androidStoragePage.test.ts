// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import StoragePage from '../../../src/components/modal/settings/pages/StoragePage';
import { useCarSettingsStore } from '../../../src/stores/useCarSettingsStore';
import { clearAllData } from '../../../src/services/db';

// 使用真实页面和车机store，仅隔离原生桥及不相关设置，避免触碰设备上的缓存。
const native = vi.hoisted(() => ({ android: true, getCacheInfo: vi.fn(), getDeviceInfo: vi.fn(), clearCache: vi.fn() }));
const storage = vi.hoisted(() => ({ cacheSizes: { playlist: '2 KB', lyrics: '1 KB', cover: '0 B', media: '0 B', analysis: '0 B', volumeBalance: '0 B' }, mediaCount: 0, onClear: vi.fn() }));
const confirmation = vi.hoisted(() => ({ ask: vi.fn() }));
vi.mock('../../../src/android/nativeBridge', () => ({ isAndroidCar: () => native.android, FoliaCar: native }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, values?: { used: string; limit: string }) => values ? `${values.used} / ${values.limit}` : key }) }));
vi.mock('../../../src/i18n/config', () => ({ default: { t: (key: string) => key } }));
vi.mock('../../../src/services/db', () => ({ clearAllData: vi.fn() }));
vi.mock('../../../src/components/shared/useConfirmDialog', () => ({ useConfirmDialog: () => ({ ask: confirmation.ask, dialog: null }) }));
vi.mock('../../../src/components/shared/ConfirmDialog', () => ({ default: ({ isOpen, onConfirm }: { isOpen: boolean; onConfirm: () => void }) => isOpen ? React.createElement('button', { onClick: onConfirm }, 'confirm-all') : null }));
vi.mock('../../../src/components/modal/settings/pages/settingsPageContext', () => ({ useSettingsPage: () => ({ isElectron: false, viewProps: { storage } }) }));
vi.mock('../../../src/components/modal/settings/pages/storage/ConfigTransferRows', () => ({ default: () => null }));
vi.mock('../../../src/components/modal/settings/pages/storage/FolderWatchGroup', () => ({ default: () => null }));
vi.mock('../../../src/services/localLibraryAutoScan', () => ({ isLocalLibraryAutoScanSupported: () => false }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
const render = async () => {
    const host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    await act(async () => root!.render(React.createElement(StoragePage)));
    return host;
};
beforeEach(() => {
    vi.clearAllMocks();
    native.android = true;
    native.getCacheInfo.mockResolvedValue({ bytes: 4.42 * 1024 * 1024, limitBytes: 1024 ** 3 });
    native.getDeviceInfo.mockResolvedValue({});
    native.clearCache.mockResolvedValue({ bytes: 1024 ** 2, limitBytes: 1024 ** 3 });
    confirmation.ask.mockResolvedValue(true);
    storage.onClear.mockReset().mockResolvedValue(undefined);
    useCarSettingsStore.setState({ cacheInfo: null, refreshing: false, clearing: false, errors: { cache: false, device: false, preferences: false } });
});
afterEach(() => { act(() => root?.unmount()); root = undefined; document.body.replaceChildren(); });

describe('缓存页的原生音频缓存', () => {
    const clearAll = async (host: HTMLElement) => {
        await act(async () => Array.from(host.querySelectorAll('button')).find(button => button.textContent === 'options.clearAll')!.click());
        await act(async () => Array.from(host.querySelectorAll('button')).find(button => button.textContent === 'confirm-all')!.click());
    };

    it('全部清理只遍历缓存分类和原生音频，绝不删除整库', async () => {
        const host = await render();
        await clearAll(host);
        expect(clearAllData).not.toHaveBeenCalled();
        expect(storage.onClear.mock.calls.map(([category]) => category)).toEqual(['playlist', 'lyrics', 'cover', 'media', 'analysis', 'volumeBalance']);
        expect(native.clearCache).toHaveBeenCalledOnce();
        expect(host.querySelector('[role="alert"]')).toBeNull();
    });

    it('全部清理遇到Web分类错误时停止并显示失败，允许重试', async () => {
        storage.onClear.mockRejectedValueOnce(new Error('test cache busy'));
        const host = await render();
        await clearAll(host);
        expect(storage.onClear).toHaveBeenCalledTimes(1);
        expect(native.clearCache).not.toHaveBeenCalled();
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('options.cacheClearFailed');
        await clearAll(host);
        expect(native.clearCache).toHaveBeenCalledOnce();
    });

    it('原生清理失败时停止后续分类，不显示假成功', async () => {
        native.clearCache.mockRejectedValueOnce(new Error('test active resource busy'));
        const host = await render();
        await clearAll(host);
        expect(storage.onClear.mock.calls.map(([category]) => category)).toEqual(['playlist', 'lyrics', 'cover']);
        expect(host.textContent).toContain('options.cacheClearFailed');
        expect(host.textContent).toContain('car.cacheError');
        expect(host.querySelector('[data-settings-row="cacheMedia"]')!.textContent).toContain('4.42 MB');
    });

    it('Android展示原生容量，不把Web DB的零首当作原生歌曲数量', async () => {
        const host = await render();
        expect(native.getCacheInfo).toHaveBeenCalledOnce();
        expect(host.textContent).toContain('4.42 MB / 1 GB');
        expect(host.textContent).not.toContain('options.cachedSongsCount');
        expect(host.querySelector('[data-settings-row="cacheMedia"]')!.textContent).toContain('4.42 MB');
    });

    it('媒体清理经确认后调用原生保护清理，并显示剩余缓存', async () => {
        const host = await render();
        await act(async () => host.querySelector<HTMLButtonElement>('[data-settings-row="cacheMedia"] button')!.click());
        expect(confirmation.ask).toHaveBeenCalledWith(expect.objectContaining({ description: 'car.clearCacheConfirm' }));
        expect(native.clearCache).toHaveBeenCalledOnce();
        expect(storage.onClear).toHaveBeenCalledWith('media');
        expect(host.querySelector('[data-settings-row="cacheMedia"]')!.textContent).toContain('1 MB');
    });

    it('取消清理时不修改缓存，非媒体分类仍走原入口', async () => {
        confirmation.ask.mockResolvedValue(false);
        const host = await render();
        await act(async () => host.querySelector<HTMLButtonElement>('[data-settings-row="cacheMedia"] button')!.click());
        expect(native.clearCache).not.toHaveBeenCalled();
        await act(async () => host.querySelector<HTMLButtonElement>('[data-settings-row="cacheLyrics"] button')!.click());
        expect(storage.onClear).toHaveBeenCalledWith('lyrics');
    });

    it('单项清理失败也显示错误，不产生未处理的拒绝', async () => {
        storage.onClear.mockRejectedValueOnce(new Error('test lyrics cache busy'));
        const host = await render();
        await act(async () => host.querySelector<HTMLButtonElement>('[data-settings-row="cacheLyrics"] button')!.click());
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('options.cacheClearFailed');
        expect(host.querySelector<HTMLButtonElement>('[data-settings-row="cacheLyrics"] button')!.disabled).toBe(false);
    });

    it('全部清理运行中关闭确认框并禁用操作，重复点击不重入', async () => {
        let finish!: () => void;
        storage.onClear.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
        const host = await render();
        await clearAll(host);
        expect(host.textContent).not.toContain('confirm-all');
        const buttons = Array.from(host.querySelectorAll<HTMLButtonElement>('[data-settings-row^="cache"] button'));
        expect(buttons.every(button => button.disabled)).toBe(true);
        await act(async () => buttons.forEach(button => button.click()));
        expect(storage.onClear).toHaveBeenCalledTimes(1);
        await act(async () => finish());
        expect(host.textContent).toContain('options.clearAll');
        expect(storage.onClear).toHaveBeenCalledTimes(6);
    });

    it('读取失败提示不可用，并支持刷新重试而不是显示0B', async () => {
        native.getCacheInfo.mockRejectedValueOnce(new Error('test native unavailable'));
        const host = await render();
        const row = host.querySelector('[data-settings-row="cacheMedia"]')!;
        expect(row.textContent).toContain('car.unavailable');
        expect(row.textContent).toContain('car.cacheError');
        expect(row.querySelector('button')!.disabled).toBe(true);
        const refresh = Array.from(host.querySelectorAll('button')).find(button => button.textContent === 'car.refresh')!;
        await act(async () => refresh.click());
        expect(row.textContent).toContain('4.42 MB');
    });

    it('普通Web保留歌曲数量与Web媒体清理，不读取原生缓存', async () => {
        native.android = false;
        const host = await render();
        expect(host.textContent).toContain('options.cachedSongsCount');
        expect(host.textContent).toContain('0 · 0 B');
        expect(native.getCacheInfo).not.toHaveBeenCalled();
        await act(async () => host.querySelector<HTMLButtonElement>('[data-settings-row="cacheMedia"] button')!.click());
        expect(storage.onClear).toHaveBeenCalledWith('media');
        expect(native.clearCache).not.toHaveBeenCalled();
    });
});
