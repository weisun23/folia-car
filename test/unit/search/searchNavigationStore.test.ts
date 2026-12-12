import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getSearchCacheKey, getSearchKinds, resolveCommandPaletteSearchSource, useSearchNavigationStore } from '@/stores/useSearchNavigationStore';
import { omni } from '@/services/onlineMusic/omni';
import { useOnlineProviderAccountStore } from '@/stores/useOnlineProviderAccountStore';
import { neteaseApi } from '@/services/onlineMusic/netease/netease';
import { getNavidromeConfig, navidromeApi } from '@/services/navidromeService';
import type { LocalSong, UnifiedSong } from '@/types';
import type { OmniCollection, OmniPage } from '@/types/onlineMusic';
import { createLocalSearchCollectionsReader } from '@/components/app/search/localSearchCollections';
import { getMixedPlaylists } from '@/services/mixedPlaylist/mixedPlaylist';
import type { TFunction } from 'i18next';
import type { LocalLibraryAssignment, LocalLibraryEntity } from '@/types/localLibrary';

vi.mock('@/services/onlineMusic/netease/netease', () => ({
    neteaseApi: {
        cloudSearch: vi.fn(),
        normalizeSongResult: vi.fn((raw: unknown) => raw),
    },
}));

vi.mock('@/services/mixedPlaylist/mixedPlaylist', () => ({ getMixedPlaylists: vi.fn(async () => []) }));

vi.mock('@/services/navidromeService', () => ({
    getNavidromeConfig: vi.fn(() => null),
    navidromeApi: {
        search: vi.fn(),
        getPlaylists: vi.fn(),
        getCoverArtUrl: vi.fn((_config, id) => 'cover-' + id),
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

    afterEach(() => {
        useOnlineProviderAccountStore.setState(useOnlineProviderAccountStore.getInitialState());
        vi.restoreAllMocks();
    });

    beforeEach(() => {
        cloudSearchMock.mockReset();
        getNavidromeConfigMock.mockReset();
        getNavidromeConfigMock.mockReturnValue(null);
        navidromeSearchMock.mockReset();
        vi.mocked(navidromeApi.getPlaylists).mockReset();
        toNavidromeSongMock.mockReset();
        useSearchNavigationStore.setState({
            homeViewTab: 'playlist',
            searchQuery: '',
            searchSourceTab: 'netease',
            searchKind: 'song',
            collectionResults: null,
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

    it('按可搜索且能打开的分类切换，平台没有专辑检索就退回歌曲', async () => {
        expect(getSearchKinds('local')).toEqual(['song', 'artist', 'album', 'playlist']);
        expect(getSearchKinds('navidrome')).toEqual(['song', 'artist', 'album', 'playlist']);
        expect(getSearchKinds('netease')).toEqual(['song', 'artist', 'album', 'playlist']);
        expect(getSearchKinds('qishui')).toEqual(['song', 'artist', 'playlist']);
        const songs = vi.spyOn(omni, 'searchProviderSongs').mockResolvedValue({ items: [], hasMore: false, nextOffset: 0 });
        await useSearchNavigationStore.getState().submitSearch({ query: 'x', sourceTab: 'qishui', kind: 'album', deps });
        expect(songs).toHaveBeenCalledWith('qishui', 'x', { limit: 30, offset: 0 });
        expect(useSearchNavigationStore.getState().searchKind).toBe('song');
    });

    it('同词切换时失效的专辑续页不能覆盖歌单，切回恢复专辑页和独立位置', async () => {
        const album = { providerId: 'netease', type: 'album', id: 'a', name: 'A' };
        const playlist = { providerId: 'netease', type: 'playlist', id: 'p', name: 'P' };
        let finish!: (page: OmniPage<OmniCollection>) => void;
        const request = vi.spyOn(omni, 'searchProviderCollections')
            .mockResolvedValueOnce({ items: [album], hasMore: true, nextOffset: 30 })
            .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
            .mockResolvedValueOnce({ items: [playlist], hasMore: false, nextOffset: 1 });
        const { submitSearch, loadMoreSearchResults, setSearchScrollTop } = useSearchNavigationStore.getState();
        await submitSearch({ query: 'x', kind: 'album', sourceTab: 'netease', deps });
        const pending = loadMoreSearchResults({ deps });
        await submitSearch({ query: 'x', kind: 'playlist', sourceTab: 'netease', deps });
        setSearchScrollTop(80, getSearchCacheKey('x', 'netease', 'album'));
        finish({ items: [{ ...album, id: 'late' }], nextOffset: 31, hasMore: false });
        await pending;
        expect(useSearchNavigationStore.getState()).toMatchObject({ collectionResults: [playlist], offset: 1, scrollTop: 0 });
        await submitSearch({ query: 'x', kind: 'album', sourceTab: 'netease', deps });
        expect(useSearchNavigationStore.getState()).toMatchObject({ collectionResults: [album], offset: 30, scrollTop: 80 });
        expect(request).toHaveBeenCalledTimes(3);
        expect(request).toHaveBeenNthCalledWith(2, 'netease', 'album', 'x', { limit: 30, offset: 30 });
    });

    it('在线歌手从已加载歌曲去重，下一页沿用歌曲游标，并保留同名不同目录的歌手', async () => {
        const track = { ...song, artists: [{ id: 'a', name: 'Singer' }, { id: 'b', name: 'Other' }] };
        const request = vi.spyOn(omni, 'searchProviderSongs')
            .mockResolvedValueOnce({ items: [track, track], hasMore: true, nextOffset: 20 })
            .mockResolvedValueOnce({ items: [track, { ...track, artists: [{ id: 'c', name: 'Singer' }] }], hasMore: false, nextOffset: 40 });
        const { submitSearch, loadMoreSearchResults } = useSearchNavigationStore.getState();
        await submitSearch({ query: 'singer', sourceTab: 'netease', deps });
        await submitSearch({ query: 'singer', sourceTab: 'netease', kind: 'artist', deps });
        expect(request).toHaveBeenCalledOnce();
        expect(useSearchNavigationStore.getState().collectionResults).toMatchObject([{ source: 'artistSong', id: 'a', track }]);
        await loadMoreSearchResults({ deps });
        expect(request).toHaveBeenLastCalledWith('netease', 'singer', { limit: 30, offset: 20 });
        expect(useSearchNavigationStore.getState().collectionResults?.map(result => result.id)).toEqual(['a', 'c']);
    });

    it('本地分类沿用曲库分组，歌手匹配专辑，聚合歌单与本地同名歌单各自保留身份', async () => {
        const localSong = {
            id: '1', fileName: 'test.mp3', title: 'Test', addedAt: 1,
            importedMetadata: { title: 'Test', titleSource: 'filename', artistNames: ['Singer'], albumName: 'Disc' },
        } as LocalSong;
        const playlists = [{ id: '1', name: 'Singer mix', songIds: ['1'], createdAt: 1, updatedAt: 1 }];
        const catalog = { entities: [], assignments: [], ready: false };
        const readLocalCollections = createLocalSearchCollectionsReader([localSong], playlists, catalog, ((key: string) => key) as TFunction);
        const search = (kind: 'artist' | 'album' | 'playlist') => useSearchNavigationStore.getState().submitSearch({
            query: 'singer', sourceTab: 'local', kind, deps: { ...deps, readLocalCollections },
        });
        await search('artist');
        expect(useSearchNavigationStore.getState().collectionResults).toMatchObject([{ type: 'artist', name: 'Singer', songIds: ['1'] }]);
        await search('album');
        expect(useSearchNavigationStore.getState().collectionResults).toMatchObject([{ name: 'Disc', artists: [{ name: 'Singer' }] }]);
        vi.mocked(getMixedPlaylists).mockResolvedValueOnce([{ ...playlists[0], tracks: [] }]);
        await search('playlist');
        expect(useSearchNavigationStore.getState().collectionResults).toMatchObject([
            { source: 'local', playlistId: '1', trackCount: 1 }, { source: 'mixed', id: '1', trackCount: 0 },
        ]);
    });

    it('Navidrome 歌手与专辑按各自偏移翻页，歌单整批查询一次后按名称与备注切页', async () => {
        const config = { serverUrl: 'https://navi.test', username: 'test', passwordHash: '' };
        getNavidromeConfigMock.mockReturnValue(config);
        useSearchNavigationStore.setState({ limit: 1 });
        const { submitSearch, loadMoreSearchResults } = useSearchNavigationStore.getState();
        const search = (kind: 'artist' | 'album' | 'playlist') => submitSearch({ query: 'A', sourceTab: 'navidrome', kind, deps });
        navidromeSearchMock.mockResolvedValueOnce({ artist: [{ id: 'ar', name: 'A', coverArt: 'art' }] }).mockResolvedValueOnce({});
        await search('artist');
        expect(useSearchNavigationStore.getState().collectionResults).toMatchObject([{ source: 'navidrome', type: 'artist', id: 'ar', coverUrl: 'cover-art' }]);
        await loadMoreSearchResults({ deps });
        expect(navidromeSearchMock).toHaveBeenLastCalledWith(config, 'A', 1, 0, 0, 0, 0, 1);
        navidromeSearchMock.mockResolvedValueOnce({
            album: [{ id: 'al', name: 'A', artist: 'Singer', artistId: 'ar', songCount: 1, duration: 2, created: '' }],
        }).mockResolvedValueOnce({});
        await search('album');
        expect(useSearchNavigationStore.getState().collectionResults).toMatchObject([{ type: 'album', albumArtist: 'Singer', trackCount: 1 }]);
        await loadMoreSearchResults({ deps });
        expect(navidromeSearchMock).toHaveBeenLastCalledWith(config, 'A', 0, 1, 0, 0, 1);
        vi.mocked(navidromeApi.getPlaylists).mockResolvedValueOnce([
            { id: 'p1', name: 'A', songCount: 1, duration: 1 }, { id: 'p2', name: 'B', comment: 'a', songCount: 2, duration: 2 },
            { id: 'p3', name: 'C', songCount: 3, duration: 3 },
        ]);
        await search('playlist');
        expect(useSearchNavigationStore.getState().collectionResults?.map(result => result.id)).toEqual(['p1']);
        await loadMoreSearchResults({ deps });
        expect(useSearchNavigationStore.getState().collectionResults?.map(result => result.id)).toEqual(['p1', 'p2']);
        expect(navidromeApi.getPlaylists).toHaveBeenCalledOnce();
        expect(useSearchNavigationStore.getState().hasMore).toBe(false);
    });

    it('Navidrome 换账号后不恢复旧歌单、未展示页或封面，重新提交才读取新账号', async () => {
        const first = { serverUrl: 'https://navi.test', username: 'first', passwordHash: 'first-secret' };
        const second = { ...first, username: 'second', passwordHash: 'second-secret' };
        getNavidromeConfigMock.mockReturnValue(first);
        useSearchNavigationStore.setState({ limit: 1 });
        const playlists = vi.mocked(navidromeApi.getPlaylists).mockResolvedValueOnce([
            { id: 'a', name: 'Mix A', coverArt: 'private', songCount: 1, duration: 1 },
            { id: 'a2', name: 'Mix A2', songCount: 2, duration: 1 },
        ]).mockResolvedValueOnce([{ id: 'b', name: 'Mix B', songCount: 1, duration: 1 }]);
        const { submitSearch, restoreSearch, invalidateSearchSource, loadMoreSearchResults } = useSearchNavigationStore.getState();
        const search = { query: 'Mix', sourceTab: 'navidrome' as const, deps };
        await submitSearch({ ...search, kind: 'playlist' });
        const key = getSearchCacheKey('Mix', 'navidrome', 'playlist');
        const cached = useSearchNavigationStore.getState().searchCache;
        expect(Object.keys(cached)).toEqual(['navidrome:playlist:mix']);
        expect(cached[key].allCollections).toHaveLength(2);
        expect(cached[key].collections?.[0]).toMatchObject({ id: 'a', coverUrl: 'cover-private' });

        getNavidromeConfigMock.mockReturnValue(second);
        invalidateSearchSource('navidrome');
        expect(useSearchNavigationStore.getState()).toMatchObject({
            collectionResults: null, searchResults: null, hasMore: false, offset: 0, scrollTop: 0,
        });
        expect(Object.keys(useSearchNavigationStore.getState().searchCache)).toEqual([]);
        restoreSearch({ ...search, kind: 'playlist' });
        await loadMoreSearchResults({ deps });
        expect(playlists).toHaveBeenCalledOnce();
        expect(useSearchNavigationStore.getState().collectionResults).toBeNull();
        navidromeSearchMock.mockResolvedValueOnce({});
        await submitSearch(search);
        await submitSearch({ ...search, kind: 'playlist' });
        expect(playlists).toHaveBeenLastCalledWith(second, true);
        expect(useSearchNavigationStore.getState().collectionResults).toMatchObject([{ id: 'b' }]);
    });

    it('清空 Navidrome 时旧续页迟到不写回，其他来源仍可恢复原列表', async () => {
        const { submitSearch, restoreSearch, loadMoreSearchResults, invalidateSearchSource } = useSearchNavigationStore.getState();
        const songRequest = vi.spyOn(omni, 'searchProviderSongs').mockResolvedValue({ items: [song], nextOffset: 1, hasMore: false });
        await submitSearch({ query: 'same', sourceTab: 'netease', deps });
        getNavidromeConfigMock.mockReturnValue({ serverUrl: 'https://navi.test', username: 'first', passwordHash: '' });
        useSearchNavigationStore.setState({ limit: 1 });
        let finish!: (response: Awaited<ReturnType<typeof navidromeApi.search>>) => void;
        navidromeSearchMock.mockResolvedValueOnce({ artist: [{ id: 'a', name: 'First' }] })
            .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
        await submitSearch({ query: 'same', sourceTab: 'navidrome', kind: 'artist', deps });
        const pending = loadMoreSearchResults({ deps });
        getNavidromeConfigMock.mockReturnValue(null);
        invalidateSearchSource('navidrome');
        finish({ artist: [{ id: 'old', name: 'Late' }] });
        await pending;
        expect(useSearchNavigationStore.getState()).toMatchObject({
            collectionResults: null, isSearching: false, isLoadingMore: false, hasMore: false, searchError: null,
        });
        expect(Object.keys(useSearchNavigationStore.getState().searchCache)).toEqual(['netease:song:same']);
        restoreSearch({ query: 'same', sourceTab: 'netease' });
        expect(useSearchNavigationStore.getState().searchResults).toEqual([song]);
        expect(songRequest).toHaveBeenCalledOnce();
    });

    it('恢复停用来源时回到当前平台，无需访问已停用平台的能力或重新请求', () => {
        const capabilities = vi.spyOn(omni, 'getProviderCapabilities');
        const songs = vi.spyOn(omni, 'searchProviderSongs');
        const collections = vi.spyOn(omni, 'searchProviderCollections');
        useOnlineProviderAccountStore.setState({ activeProviderId: 'netease', disabledProviders: ['kugou'] });
        expect(getSearchKinds('kugou')).toEqual(['song']);
        useSearchNavigationStore.getState().restoreSearch({ query: 'same', sourceTab: 'kugou', kind: 'playlist' });
        expect(useSearchNavigationStore.getState()).toMatchObject({
            searchSourceTab: 'netease', searchKind: 'playlist', searchResults: null, collectionResults: null,
        });
        expect(capabilities).not.toHaveBeenCalledWith('kugou');
        expect(songs).not.toHaveBeenCalled();
        expect(collections).not.toHaveBeenCalled();
    });

    it('停用其他来源不会取消当前请求，主动重置后不能恢复已退出平台的结果', async () => {
        const { submitSearch, resetRuntime, restoreSearch } = useSearchNavigationStore.getState();
        let finish!: (page: OmniPage<UnifiedSong>) => void;
        vi.spyOn(omni, 'searchProviderSongs').mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
        const pending = submitSearch({ query: 'same', sourceTab: 'netease', deps });
        useSearchNavigationStore.getState().invalidateSearchSource('kugou');
        finish({ items: [song], hasMore: false, nextOffset: 1 });
        expect(await pending).toBe(true);
        resetRuntime('qq');
        restoreSearch({ query: 'same', sourceTab: 'netease' });
        expect(useSearchNavigationStore.getState().searchResults).toBeNull();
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
