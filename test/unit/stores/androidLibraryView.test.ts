// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

// 默认浏览方式是设备本机偏好，重建store后仍使用用户保存的选择。
vi.mock('../../../src/i18n/config', () => ({ default: { t: (key: string) => key } }));
vi.mock('../../../src/stores/useHomeCardPositionStore', () => ({ useHomeCardPositionStore: { getState: () => ({ clear: vi.fn() }) } }));
vi.mock('../../../src/stores/useStatusMessageStore', () => ({ setStatusMessage: vi.fn() }));

beforeEach(() => { localStorage.clear(); vi.resetModules(); });

const loadStore = async () => (await import('../../../src/stores/useHomeLayoutSettingsStore')).useHomeLayoutSettingsStore;

describe('Android默认曲库浏览方式', () => {
    it('旧歌曲墙选择不再决定歌单目录；目录首次默认纵向网格', async () => {
        localStorage.setItem('android_library_view', 'mosaic');
        const store = await loadStore();
        expect(store.getState().androidLibraryView).toBe('mosaic');
        expect(store.getState().androidDirectoryView).toBe('grid');
        store.getState().handleSetAndroidDirectoryView('wall');
        expect(store.getState().androidLibraryView).toBe('mosaic');
        expect(localStorage.getItem('android_directory_view')).toBe('wall');
        vi.resetModules();
        expect((await loadStore()).getState().androidDirectoryView).toBe('wall');
    });
    it.each([null, '', 'carousel', 'unknown'])('未设置或非法值%s时使用四向墙', async value => {
        if (value !== null) localStorage.setItem('android_library_view', value);
        const store = await loadStore();
        expect(store.getState().androidLibraryView).toBe('wall');
    });

    it.each(['grid', 'wall', 'mosaic'] as const)('保存%s后新建页面会话仍读取同一默认方式', async value => {
        const store = await loadStore();
        expect(store.getState().handleSetAndroidLibraryView).toBeTypeOf('function');
        store.getState().handleSetAndroidLibraryView(value);
        expect(store.getState().androidLibraryView).toBe(value);
        expect(localStorage.getItem('android_library_view')).toBe(value);
        vi.resetModules();
        expect((await loadStore()).getState().androidLibraryView).toBe(value);
    });
});
