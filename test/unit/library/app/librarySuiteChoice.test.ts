import { afterEach, describe, expect, it } from 'vitest';
import { getActiveLibrarySuiteId, hasOnboardingLibrarySuiteChoice, LIBRARY_HOME_SESSION_KEY, listLibrarySuiteOptions, listOnboardingLibrarySuiteIds, resolveCurrentLibrarySessionKey } from '@/library/app/librarySuiteChoice';
import { hasLibrarySuiteChoice, resolveActiveLibrarySuiteId } from '@/library/registry';
import { useLibrarySuiteStore } from '@/library/core/suite/useLibrarySuiteStore';
import { useCollectionNavigationStore } from '@/stores/useCollectionNavigationStore';
import type { GridViewCollectionDescriptor } from '@/library/core/collection/collection.contract';

// 单一触控曲库仍复用当前浏览会话；旧选择在渲染边界回退，不会重新挂载不同界面。
afterEach(() => {
    useLibrarySuiteStore.setState({ suite: 'grid' });
    useCollectionNavigationStore.getState().clear();
});

describe('effective library suite', () => {
    it.each(['grid', 'tui', 'bravais', 'retired'])('选择 %s 生效为 grid', suite => {
        useLibrarySuiteStore.setState({ suite });
        expect(resolveActiveLibrarySuiteId(suite)).toBe('grid');
        expect(getActiveLibrarySuiteId()).toBe('grid');
    });
    it('只提供 grid，首启不再询问曲库变体', () => {
        expect(listLibrarySuiteOptions()).toEqual([{ id: 'grid', labelKey: 'libraryTui.rendererGrid' }]);
        expect(listOnboardingLibrarySuiteIds()).toEqual(['grid']);
        expect(hasLibrarySuiteChoice()).toBe(false);
        expect(hasOnboardingLibrarySuiteChoice()).toBe(false);
    });
    it('当前浏览会话仍定位首页或集合栈顶', () => {
        expect(resolveCurrentLibrarySessionKey()).toBe(LIBRARY_HOME_SESSION_KEY);
        const album = { source: 'online', providerId: 'netease', id: 'a', name: 'Album', type: 'album' } as unknown as GridViewCollectionDescriptor;
        useCollectionNavigationStore.getState().openRoot(album, 'home');
        expect(resolveCurrentLibrarySessionKey()).toBe('online:netease:album:a');
    });
});
