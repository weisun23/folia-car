import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getSearchCacheKey, resolveCommandPaletteSearchSource, useSearchNavigationStore } from '@/stores/useSearchNavigationStore';
import { omni } from '@/services/onlineMusic/omni';
import { neteaseApi } from '@/services/onlineMusic/netease/netease';
import { getNavidromeConfig, navidromeApi } from '@/services/navidromeService';
import type { LocalSong, UnifiedSong } from '@/types';
import type { LocalLibraryAssignment, LocalLibraryEntity } from '@/types/localLibrary';

vi.mock('@/services/onlineMusic/netease/netease', () => ({
    neteaseApi: {
        cloudSearch: vi.fn(),
        normalizeSongResult: vi.fn((raw: unknown) => raw),
    },
}));

vi.mock('@/services/navidromeService', () => ({
    getNavidromeConfig: vi.fn(() => null),
    navidromeApi: {
        search: vi.fn(),
        toNavidromeSong: vi.fn(),
    },
}));

describe('useSearchNavigationStore', () => {
    const cloudSearchMock = vi.mocked(neteaseApi.cloudSearch);
    const getNavidromeConfigMock = vi.mocked(getNavidromeConfig);
    const navidromeSearchMock = vi.mocked(navidromeApi.search);
    const toNavidromeSongMock = vi.mocked(navidromeApi.toNavidromeSong);
    const deps = {
        localSongs: [],
        t: (_key: string, fallback?: string) => fallback || '',
    };
    const song: UnifiedSong = {
        id: 1, name: 'Test', artists: [], album: { id: 1, name: 'Album' }, durationMs: 1000,
        sourceRef: { kind: 'online', providerId: 'netease', mediaId: '1' },
    };

    afterEach(() => vi.restoreAllMocks());

    beforeEach(() => {
        cloudSearchMock.mockReset();
        getNavidromeConfigMock.mockReset();
        getNavidromeConfigMock.mockReturnValue(null);
        navidromeSearchMock.mockReset();
        toNavidromeSongMock.mockReset();
        useSearchNavigationStore.setState({
            homeViewTab: 'playlist',
            searchQuery: '',
            searchSourceTab: 'netease',
            searchResults: null,
            searchReturnView: 'home',
            isSearchOpen: false,
            isSearching: false,
            isLoadingMore: false,
            searchError: null,
            requestId: 0,
            offset: 0,
            limit: 30,
            hasMore: false,
            scrollTop: 0,
            searchCache: {},
        });
    });

    it.each(['closed', 'reopened'])('离开后迟到成功不能抢回界面：%s', async mode => {
        let finish!: (value: any) => void;
        cloudSearchMock.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
        const pending = useSearchNavigationStore.getState().submitSearch({ query: 'old', sourceTab: 'netease', deps });
        useSearchNavigationStore.getState().hideSearchOverlay();
        if (mode === 'reopened') useSearchNavigationStore.getState().restoreSearch({ query: '', sourceTab: 'netease' });
        finish({ result: { songs: [{ id: 99, name: 'late', artists: [], album: { name: '' } }], songCount: 1 } });
        expect(await pending).toBe(false);
        const state = useSearchNavigationStore.getState();
        expect(state.isSearchOpen).toBe(mode === 'reopened');
        expect(state.isSearching).toBe(false);
        expect(state.searchResults).toBeNull();
        if (mode === 'reopened') expect(state.searchQuery).toBe('');
    });

    it('离开后迟到失败不能发布错误或要求重新导航', async () => {
        let fail!: (error: Error) => void;
        cloudSearchMock.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; }));
        const pending = useSearchNavigationStore.getState().submitSearch({ query: 'old', sourceTab: 'netease', deps });
        useSearchNavigationStore.getState().hideSearchOverlay();
        fail(new Error('expected late network failure'));
        expect(await pending).toBe(false);
        expect(useSearchNavigationStore.getState().searchError).toBeNull();
        expect(useSearchNavigationStore.getState().isSearchOpen).toBe(false);
    });

    it('uses the active online provider for command palette searches', () => {
        expect(resolveCommandPaletteSearchSource({
            id: 1,
            name: 'NetEase track still playing',
            artists: [],
            album: { id: 1, name: '' },
            durationMs: 1,
        }, 'netease', 'kugou')).toBe('kugou');
        expect(resolveCommandPaletteSearchSource(null, 'netease', 'kugou')).toBe('kugou');
    });

    it('submits a local search and opens the overlay', async () => {
        const didSearch = await useSearchNavigationStore.getState().submitSearch({
            query: 'world',
            sourceTab: 'local',
            deps: {
                ...deps,
                localSongs: [
                    {
                        id: '1',
                        fileName: 'hello.mp3',
                        filePath: '/tmp/hello.mp3',
                        duration: 120000,
                        fileSize: 10,
                        mimeType: 'audio/mpeg',
                        addedAt: 1,
                        title: 'Hello World',
                        titleOrigin: 'import',
                        importedMetadata: { title: 'Hello World', titleSource: 'filename', artistNames: ['Singer'], albumName: 'Album' },
                    },
                ],
            },
        });

        const state = useSearchNavigationStore.getState();

        expect(didSearch).toBe(true);
        expect(state.isSearchOpen).toBe(true);
        expect(state.searchQuery).toBe('world');
        expect(state.searchSourceTab).toBe('local');
        expect(state.searchResults).toHaveLength(1);
        expect(state.hasMore).toBe(false);
    });

    it('本地歌曲按匹配顺序分页，末页不重复，切词前尚未写回的位置跟随原列表', async () => {
        const localSongs: LocalSong[] = Array.from({ length: 71 }, (_, i) => ({
            id: `id-${i}`, fileName: `${i}.mp3`, filePath: `/${i}.mp3`, duration: 1000, fileSize: 10,
            mimeType: 'audio/mpeg', addedAt: 1, titleOrigin: 'import', title: i === 1 ? 'other' : `Song ${i}`,
            importedMetadata: { title: String(i), titleSource: 'filename', artistNames: ['Artist'] },
        }));
        const localDeps = { ...deps, localSongs };
        const { submitSearch, loadMoreSearchResults, restoreSearch, setSearchScrollTop } = useSearchNavigationStore.getState();
        await submitSearch({ query: 'song', sourceTab: 'local', deps: localDeps });
        expect(useSearchNavigationStore.getState()).toMatchObject({ offset: 30, hasMore: true });
        expect(useSearchNavigationStore.getState().searchResults).toHaveLength(30);
        await loadMoreSearchResults({ deps: localDeps });
        await loadMoreSearchResults({ deps: localDeps });
        await loadMoreSearchResults({ deps: localDeps });
        expect(useSearchNavigationStore.getState()).toMatchObject({ offset: 70, hasMore: false });
        expect(useSearchNavigationStore.getState().searchResults?.map(item => item.localRef?.songId))
            .toEqual(localSongs.filter(item => item.title !== 'other').map(item => item.id));

        await submitSearch({ query: 'other', sourceTab: 'local', deps: localDeps });
        setSearchScrollTop(2048, getSearchCacheKey('song', 'local'));
        expect(useSearchNavigationStore.getState().scrollTop).toBe(0);
        restoreSearch({ query: 'song', sourceTab: 'local' });
        expect(useSearchNavigationStore.getState()).toMatchObject({ offset: 70, scrollTop: 2048, hasMore: false });
    });

    it.each([
        { name: '空页仍报有下一页', items: [], nextOffset: 2 },
        { name: '游标未推进', items: [song], nextOffset: 1 },
    ])('自动续页遇到$name时停止，返回后也不会再取同一页', async ({ items, nextOffset }) => {
        const search = vi.spyOn(omni, 'searchProviderSongs')
            .mockResolvedValueOnce({ items: [song], nextOffset: 1, hasMore: true })
            .mockResolvedValueOnce({ items, nextOffset, hasMore: true });
        const { submitSearch, loadMoreSearchResults, restoreSearch } = useSearchNavigationStore.getState();
        await submitSearch({ query: 'test', sourceTab: 'netease', deps });
        await loadMoreSearchResults({ deps });
        restoreSearch({ query: '', sourceTab: 'local' });
        restoreSearch({ query: 'test', sourceTab: 'netease' });
        await loadMoreSearchResults({ deps });
        expect(search).toHaveBeenCalledTimes(2);
        expect(useSearchNavigationStore.getState()).toMatchObject({ offset: 1, hasMore: false, isLoadingMore: false });
    });

    it.each(['编辑', '关闭'])('%s搜索时取消旧续页，连续触底与手动点击只发一次', async action => {
        let finish!: (page: Awaited<ReturnType<typeof omni.searchProviderSongs>>) => void;
        const search = vi.spyOn(omni, 'searchProviderSongs')
            .mockResolvedValueOnce({ items: [song], nextOffset: 1, hasMore: true })
            .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
        const { submitSearch, loadMoreSearchResults, setSearchQuery, hideSearchOverlay } = useSearchNavigationStore.getState();
        await submitSearch({ query: 'test', sourceTab: 'netease', deps });
        const pending = loadMoreSearchResults({ deps });
        await loadMoreSearchResults({ deps });
        if (action === '编辑') setSearchQuery('new');
        else hideSearchOverlay();
        finish({ items: [{ ...song, id: 2 }], nextOffset: 2, hasMore: true });
        await pending;
        await loadMoreSearchResults({ deps });
        expect(search).toHaveBeenCalledTimes(2);
        const state = useSearchNavigationStore.getState();
        expect(state.isLoadingMore).toBe(false);
        expect(state.searchResults).toEqual(action === '编辑' ? null : [song]);
    });

    it('appends more netease results when loading the next page', async () => {
        cloudSearchMock
            .mockResolvedValueOnce({
                result: {
                    songs: [
                        { id: 1, name: 'Track 1', artists: [], album: { id: 1, name: 'Album 1' }, durationMs: 1000 },
                        { id: 2, name: 'Track 2', artists: [], album: { id: 2, name: 'Album 2' }, durationMs: 1000 },
                    ],
                    songCount: 4,
                },
            } as any)
            .mockResolvedValueOnce({
                result: {
                    songs: [
                        { id: 3, name: 'Track 3', artists: [], album: { id: 3, name: 'Album 3' }, durationMs: 1000 },
                        { id: 4, name: 'Track 4', artists: [], album: { id: 4, name: 'Album 4' }, durationMs: 1000 },
                    ],
                    songCount: 4,
                },
            } as any);

        await useSearchNavigationStore.getState().submitSearch({
            query: 'folio',
            sourceTab: 'netease',
            deps,
        });

        await useSearchNavigationStore.getState().loadMoreSearchResults({ deps });

        const state = useSearchNavigationStore.getState();

        expect(cloudSearchMock).toHaveBeenNthCalledWith(1, 'folio', 30, 0);
        expect(cloudSearchMock).toHaveBeenNthCalledWith(2, 'folio', 30, 2);
        expect(state.searchResults).toHaveLength(4);
        expect(state.hasMore).toBe(false);
        expect(state.offset).toBe(4);
    });

    it('restores the matching cached search results and scroll position', async () => {
        cloudSearchMock.mockResolvedValueOnce({
            result: {
                songs: [{ id: 9, name: 'Cached', artists: [], album: { id: 1, name: 'Album' }, durationMs: 1000 }],
                songCount: 1,
            },
        } as any);
        await useSearchNavigationStore.getState().submitSearch({
            query: 'cached',
            sourceTab: 'netease',
            deps,
        });
        useSearchNavigationStore.getState().setSearchScrollTop(240);
        useSearchNavigationStore.setState({ isSearchOpen: false, searchResults: null, scrollTop: 0 });

        useSearchNavigationStore.getState().restoreSearch({
            query: 'cached',
            sourceTab: 'netease',
        });

        const state = useSearchNavigationStore.getState();
        expect(state.isSearchOpen).toBe(true);
        expect(state.searchQuery).toBe('cached');
        expect(state.searchResults).toHaveLength(1);
        expect(state.scrollTop).toBe(240);
    });

    it('does not reuse cached results from a different query', async () => {
        cloudSearchMock.mockResolvedValueOnce({
            result: {
                songs: [{ id: 9, name: 'Cached', artists: [], album: { id: 1, name: 'Album' }, durationMs: 1000 }],
                songCount: 1,
            },
        } as any);
        await useSearchNavigationStore.getState().submitSearch({
            query: 'cached',
            sourceTab: 'netease',
            deps,
        });

        useSearchNavigationStore.getState().restoreSearch({
            query: 'different',
            sourceTab: 'netease',
        });

        expect(useSearchNavigationStore.getState().searchResults).toBeNull();
    });

    it('searches Navidrome songs through the configured source adapter', async () => {
        getNavidromeConfigMock.mockReturnValue({ baseUrl: 'https://navi.test' } as any);
        navidromeSearchMock.mockResolvedValue({
            song: [{ id: 'song-1', title: 'Navidrome Track' }],
        } as any);
        toNavidromeSongMock.mockReturnValue({
            id: 'song-1',
            name: 'Navidrome Track',
            artists: [{ id: 0, name: 'Artist' }],
            album: { id: 0, name: 'Album' },
            durationMs: 1000,
            isNavidrome: true,
        } as any);

        await useSearchNavigationStore.getState().submitSearch({
            query: 'navi',
            sourceTab: 'navidrome',
            deps,
        });

        expect(navidromeSearchMock).toHaveBeenCalled();
        expect(useSearchNavigationStore.getState().searchResults?.[0]).toEqual(expect.objectContaining({
            name: 'Navidrome Track',
            isNavidrome: true,
        }));
    });

    it('Navidrome 歌曲按 songOffset 续页，短页到头', async () => {
        getNavidromeConfigMock.mockReturnValue({ serverUrl: 'https://navi.test', username: 'test', passwordHash: '' });
        const page = (start: number, count: number) => ({
            song: Array.from({ length: count }, (_, i) => ({ id: String(start + i) })),
        }) as Awaited<ReturnType<typeof navidromeApi.search>>;
        navidromeSearchMock.mockResolvedValueOnce(page(0, 30)).mockResolvedValueOnce(page(30, 5));
        toNavidromeSongMock.mockImplementation((_config, item) => ({
            ...song, id: item.id, isNavidrome: true, sourceRef: { kind: 'navidrome', mediaId: item.id },
            navidromeData: { id: item.id, streamUrl: '', artistId: '', albumId: '', path: '', suffix: '' },
        }));
        const { submitSearch, loadMoreSearchResults } = useSearchNavigationStore.getState();
        await submitSearch({ query: 'test', sourceTab: 'navidrome', deps });
        expect(useSearchNavigationStore.getState()).toMatchObject({ offset: 30, hasMore: true });
        await loadMoreSearchResults({ deps });
        expect(navidromeSearchMock).toHaveBeenNthCalledWith(1, expect.anything(), 'test', 0, 0, 30, 0);
        expect(navidromeSearchMock).toHaveBeenNthCalledWith(2, expect.anything(), 'test', 0, 0, 30, 30);
        expect(useSearchNavigationStore.getState()).toMatchObject({ offset: 35, hasMore: false });
        expect(useSearchNavigationStore.getState().searchResults?.[34].id).toBe('34');
    });

    it('attaches stable local artist and album entity ids to local results', async () => {
        const entities: LocalLibraryEntity[] = [
            {
                id: 'artist-1',
                kind: 'artist',
                displayName: 'Singer',
                aliases: ['Singer'],
                normalizedAliases: ['singer'],
                createdAt: 1,
                updatedAt: 1,
            },
            {
                id: 'album-1',
                kind: 'album',
                displayName: 'Album',
                aliases: ['Album'],
                normalizedAliases: ['album'],
                createdAt: 1,
                updatedAt: 1,
            },
        ];
        const assignments: LocalLibraryAssignment[] = [{
            songId: 'local-1',
            artistEntityIds: ['artist-1'],
            albumEntityId: 'album-1',
            artistOrigin: 'import',
            albumOrigin: 'import',
            updatedAt: 1,
        }];

        await useSearchNavigationStore.getState().submitSearch({
            query: 'local',
            sourceTab: 'local',
            deps: {
                ...deps,
                localSongs: [{
                    id: 'local-1',
                    fileName: 'local.mp3',
                    filePath: '/local.mp3',
                    duration: 1000,
                    fileSize: 1,
                    mimeType: 'audio/mpeg',
                    addedAt: 1,
                    title: 'Local',
                    titleOrigin: 'import',
                    importedMetadata: { title: 'Local', titleSource: 'filename', artistNames: ['Singer'], albumName: 'Album' },
                }],
                localLibraryCatalog: { entities, assignments },
            },
        });

        const [result] = useSearchNavigationStore.getState().searchResults || [];
        expect(result.artists[0]).toEqual(expect.objectContaining({ entityId: 'artist-1' }));
        expect(result.album).toEqual(expect.objectContaining({ entityId: 'album-1' }));
    });

    it('keeps the newest result when an older request resolves later', async () => {
        let resolveFirst: ((value: any) => void) | undefined;
        cloudSearchMock
            .mockImplementationOnce(() => new Promise(resolve => {
                resolveFirst = resolve;
            }))
            .mockResolvedValueOnce({
                result: {
                    songs: [{ id: 2, name: 'Newest', artists: [], album: { id: 2, name: 'Album' }, durationMs: 1000 }],
                    songCount: 1,
                },
            } as any);

        const firstRequest = useSearchNavigationStore.getState().submitSearch({
            query: 'old',
            sourceTab: 'netease',
            deps,
        });
        await useSearchNavigationStore.getState().submitSearch({
            query: 'new',
            sourceTab: 'netease',
            deps,
        });
        resolveFirst?.({
            result: {
                songs: [{ id: 1, name: 'Old', artists: [], album: { id: 1, name: 'Album' }, durationMs: 1000 }],
                songCount: 1,
            },
        });
        await firstRequest;

        expect(useSearchNavigationStore.getState().searchQuery).toBe('new');
        expect(useSearchNavigationStore.getState().searchResults?.[0]?.name).toBe('Newest');
    });

    it('exposes a recoverable error state after a failed search', async () => {
        cloudSearchMock.mockRejectedValueOnce(new Error('network'));

        await useSearchNavigationStore.getState().submitSearch({
            query: 'failure',
            sourceTab: 'netease',
            deps,
        });

        // 实际导航会在提交后立即恢复同一个搜索路由。
        useSearchNavigationStore.getState().restoreSearch({ query: 'failure', sourceTab: 'netease' });
        expect(useSearchNavigationStore.getState()).toMatchObject({
            isSearching: false,
            searchResults: [],
            searchError: 'network',
        });
    });

    it('retains paged results and can retry after a load-more error', async () => {
        cloudSearchMock
            .mockResolvedValueOnce({
                result: {
                    songs: [{ id: 1, name: 'First', artists: [], album: { id: 1, name: 'Album' }, durationMs: 1000 }],
                    songCount: 2,
                },
            } as any)
            .mockRejectedValueOnce(new Error('page failed'))
            .mockResolvedValueOnce({
                result: {
                    songs: [{ id: 2, name: 'Second', artists: [], album: { id: 1, name: 'Album' }, durationMs: 1000 }],
                    songCount: 2,
                },
            } as any);

        await useSearchNavigationStore.getState().submitSearch({
            query: 'paged',
            sourceTab: 'netease',
            deps,
        });
        await useSearchNavigationStore.getState().loadMoreSearchResults({ deps });

        useSearchNavigationStore.getState().restoreSearch({ query: 'paged', sourceTab: 'netease' });
        expect(useSearchNavigationStore.getState()).toMatchObject({
            searchError: 'page failed',
            hasMore: true,
        });
        expect(useSearchNavigationStore.getState().searchResults).toHaveLength(1);

        await useSearchNavigationStore.getState().loadMoreSearchResults({ deps });

        expect(useSearchNavigationStore.getState().searchError).toBeNull();
        expect(useSearchNavigationStore.getState().searchResults).toHaveLength(2);
        expect(useSearchNavigationStore.getState().hasMore).toBe(false);
    });

    it('moves the online source to the active provider without clearing results', () => {
        const results = [{ id: 1, name: 'Kept' }] as any;
        useSearchNavigationStore.setState({ searchSourceTab: 'netease', searchResults: results, searchQuery: 'q' });

        useSearchNavigationStore.getState().followOnlineProvider('folium.mod-a.source');

        expect(useSearchNavigationStore.getState()).toMatchObject({
            searchSourceTab: 'folium.mod-a.source',
            searchResults: results,
            searchQuery: 'q',
        });
    });

    it('leaves a local or Navidrome source alone when the active provider changes', () => {
        useSearchNavigationStore.setState({ searchSourceTab: 'local' });
        useSearchNavigationStore.getState().followOnlineProvider('kugou');
        expect(useSearchNavigationStore.getState().searchSourceTab).toBe('local');

        useSearchNavigationStore.setState({ searchSourceTab: 'navidrome' });
        useSearchNavigationStore.getState().followOnlineProvider('kugou');
        expect(useSearchNavigationStore.getState().searchSourceTab).toBe('navidrome');
    });
});
