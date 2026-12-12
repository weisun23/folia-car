// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UnifiedSong } from '@/types';
import SearchWorkspace from '@/components/app/search/SearchWorkspace';
import { useMixedDialog } from '@/components/mixedPlaylist/MixedPlaylistDialog';
import { DEFAULT_THEME } from '@/services/baseThemes';
import { omni } from '@/services/onlineMusic/omni';
import { useCollectionNavigationStore } from '@/stores/useCollectionNavigationStore';
import { getSearchCacheKey, useSearchNavigationStore } from '@/stores/useSearchNavigationStore';
import { useSettingsModalStore } from '@/stores/useSettingsModalStore';

// 用真实虚拟列表区分可见行和预渲染行，只模拟车机平台及两行高的视口。
vi.mock('@/android/nativeBridge', () => ({ isAndroidCar: () => true }));
vi.mock('react-i18next', async load => ({
    ...await load<typeof import('react-i18next')>(), useTranslation: () => ({ t: (key: string) => key }),
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const tracks: UnifiedSong[] = Array.from({ length: 60 }, (_, index) => ({
    id: index, name: `歌曲${index}`, artists: [], album: { id: 1, name: '专辑' }, durationMs: 1000,
    sourceRef: { kind: 'local', mediaId: String(index) }, isLocal: true,
}));
let root: Root;
beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class {
        constructor(private callback: ResizeObserverCallback) {}
        observe(target: Element) {
            this.callback([{ target, contentRect: { width: 1080, height: 256 } } as ResizeObserverEntry], this as ResizeObserver);
        }
        unobserve() {}
        disconnect() {}
    });
    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    const results = tracks.slice(0, 30);
    const entry = { results, offset: 30, hasMore: true, scrollTop: 128 };
    useSearchNavigationStore.setState({ searchCache: { [getSearchCacheKey('歌曲', 'local')]: entry } });
    useSearchNavigationStore.getState().restoreSearch({ query: '歌曲', sourceTab: 'local' });
});
afterEach(() => {
    act(() => root.unmount());
    document.body.replaceChildren();
    useSearchNavigationStore.setState(useSearchNavigationStore.getInitialState());
    useMixedDialog.setState({ request: null });
    useSettingsModalStore.getState().closeSettings();
    useCollectionNavigationStore.getState().clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

const mount = () => {
    const onLoadMore = vi.fn(() => useSearchNavigationStore.setState({ isLoadingMore: true }));
    const onSubmitSearch = vi.fn();
    const onAddTrackToQueue = vi.fn();
    const onOpenCollection = vi.fn();
    const onOpenArtist = vi.fn();
    act(() => root.render(React.createElement(SearchWorkspace, {
        theme: DEFAULT_THEME, isDaylight: false, onClose: vi.fn(), onSubmitSearch, onLoadMore,
        onPlayTrack: vi.fn(), onAddTrackToQueue, onOpenArtist, onOpenCollection, onOpenAlbum: vi.fn(),
    })));
    const list = document.querySelector<HTMLElement>('[role="list"]')!;
    const scroll = (row: number) => act(() => {
        list.scrollTop = row * 128;
        list.dispatchEvent(new Event('scroll'));
    });
    return { list, scroll, onLoadMore, onSubmitSearch, onAddTrackToQueue, onOpenArtist, onOpenCollection };
};

describe('车机歌曲搜索', () => {
    it('有关键词时点击分类直接搜索，空词可先选分类再输入', () => {
        const { onSubmitSearch } = mount();
        const select = (kind: string) => act(() => document.querySelector<HTMLButtonElement>(`[data-search-kind="${kind}"]`)!.click());
        select('album');
        expect(onSubmitSearch).toHaveBeenCalledWith('local', 'album');
        act(() => useSearchNavigationStore.getState().setSearchQuery(''));
        select('artist');
        expect(useSearchNavigationStore.getState().searchKind).toBe('artist');
        expect(onSubmitSearch).toHaveBeenCalledOnce();
        act(() => useSearchNavigationStore.getState().setSearchQuery('歌手'));
        act(() => document.querySelector<HTMLButtonElement>('button[type="submit"]')!.click());
        expect(onSubmitSearch).toHaveBeenLastCalledWith('local', 'artist');
    });

    it('集合行直接打开详情，聚合歌单保留本地搜索页并交给已有弹窗', () => {
        const album = { id: 'album', name: '专辑', source: 'local' as const, type: 'album' as const, songIds: ['0'] };
        useSearchNavigationStore.setState({ searchKind: 'album', collectionResults: [album], searchResults: [], hasMore: false });
        const { onOpenCollection, onOpenArtist } = mount();
        const open = () => act(() => document.querySelector<HTMLButtonElement>('[role="list"] button')!.click());
        open();
        expect(onOpenCollection).toHaveBeenCalledWith(album);
        act(() => useSearchNavigationStore.setState({
            searchKind: 'artist',
            collectionResults: [{ source: 'artistSong', type: 'artist', id: 7, name: '歌手', track: tracks[0] }],
        }));
        open();
        expect(onOpenArtist).toHaveBeenCalledWith(tracks[0], '歌手', 7);
        act(() => useSearchNavigationStore.setState({
            searchKind: 'playlist',
            collectionResults: [{ source: 'mixed', type: 'playlist', id: 'mix', name: '跨平台', trackCount: 2 }],
        }));
        open();
        expect(useMixedDialog.getState().request).toEqual({ initialId: 'mix' });
        expect(useSearchNavigationStore.getState().isSearchOpen).toBe(true);
        expect(onOpenCollection).toHaveBeenCalledOnce();
    });

    it('滚动停稳仅写入缓存，离开时补记最后位置，返回不唤起输入框', () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const { scroll } = mount();
        const getLabel = vi.spyOn(omni, 'getProviderLabel');
        scroll(5);
        scroll(12);
        expect(useSearchNavigationStore.getState().scrollTop).toBe(128);
        act(() => { vi.advanceTimersByTime(120); });
        expect(useSearchNavigationStore.getState().scrollTop).toBe(12 * 128);
        expect(getLabel).not.toHaveBeenCalled();
        scroll(16);
        act(() => root.render(null));
        useSearchNavigationStore.getState().restoreSearch({ query: '歌曲', sourceTab: 'local' });
        expect(mount().list.scrollTop).toBe(16 * 128);
        expect(document.activeElement).not.toBe(document.querySelector('input'));
    });

    it('可见最后四行时自动续页，快速追加不会回到上次保存的位置', () => {
        const { list, scroll, onLoadMore, onAddTrackToQueue } = mount();
        expect(list.scrollTop).toBe(128);
        const add = list.querySelector<HTMLButtonElement>('button[aria-label="navidrome.addToQueue"]')!;
        expect(add.hasAttribute('data-car-touch-target')).toBe(true);
        act(() => add.click());
        expect(onAddTrackToQueue).toHaveBeenCalledOnce();
        scroll(23);
        expect(onLoadMore).not.toHaveBeenCalled();
        scroll(25);
        scroll(27);
        expect(onLoadMore).toHaveBeenCalledOnce();
        act(() => useSearchNavigationStore.setState({ searchResults: tracks, isLoadingMore: false, hasMore: false }));
        expect(list.scrollTop).toBe(27 * 128);
        scroll(58);
        expect(onLoadMore).toHaveBeenCalledOnce();
    });

    it('设置、集合遮挡和续页失败时不自动请求，保留手动重试', () => {
        const { scroll, onLoadMore } = mount();
        const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
        scroll(25);
        expect(onLoadMore).not.toHaveBeenCalled();
        act(() => useSettingsModalStore.getState().openSettings());
        hidden.mockRestore();
        scroll(26);
        expect(onLoadMore).not.toHaveBeenCalled();
        act(() => {
            useCollectionNavigationStore.getState().openRoot({ source: 'local', type: 'playlist', id: 'p', name: 'p', songIds: [] }, 'search');
            useSettingsModalStore.getState().closeSettings();
        });
        scroll(27);
        expect(onLoadMore).not.toHaveBeenCalled();
        act(() => {
            useSearchNavigationStore.setState({ searchError: 'offline' });
            useCollectionNavigationStore.getState().clear();
        });
        scroll(28);
        expect(onLoadMore).not.toHaveBeenCalled();
        const retry = Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'search.retry');
        act(() => retry!.click());
        expect(onLoadMore).toHaveBeenCalledOnce();
    });

    it('空输入先切换来源，输入后可直接触屏提交', () => {
        useSearchNavigationStore.getState().restoreSearch({ query: '', sourceTab: 'netease', returnView: 'player' });
        const { onSubmitSearch } = mount();
        act(() => document.querySelectorAll<HTMLButtonElement>('nav button')[1].click());
        expect(useSearchNavigationStore.getState()).toMatchObject({ searchSourceTab: 'local', searchReturnView: 'player' });
        expect(onSubmitSearch).not.toHaveBeenCalled();
        act(() => useSearchNavigationStore.getState().setSearchQuery('歌曲'));
        act(() => document.querySelector<HTMLButtonElement>('button[type="submit"]')!.click());
        expect(onSubmitSearch).toHaveBeenCalledOnce();
        expect(document.activeElement).not.toBe(document.querySelector('input'));
    });
});
