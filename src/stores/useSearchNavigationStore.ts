import { create } from 'zustand';
import { getNavidromeConfig, navidromeApi } from '../services/navidromeService';
import type { HomeViewTab, LocalSong, SongResult, UnifiedSong } from '../types';
import { DEFAULT_ONLINE_PROVIDER_ID } from '../types/onlineMusic';
import type { MediaId, OmniCollection, OmniSearchKind, OnlineProviderId } from '../types/onlineMusic';
import type { LocalGridViewCollectionDescriptor, NavidromeGridViewCollectionDescriptor } from '../library/core/collection/collection.contract';
import { canResolveSongCatalogRef } from '../services/onlineMusic/catalogRefs';
import { getProviderSongMetadata } from '../services/onlineMusic/songMetadata';
import {
    applyLocalLibraryEntityDisplay,
    buildUnifiedLocalSong,
    type LocalLibraryDisplayCatalog,
} from '../services/playbackAdapters';
import { omni } from '../services/onlineMusic/omni';
import { isLocalPlaybackSong, isNavidromePlaybackSong } from '../utils/appPlaybackGuards';

const LAST_HOME_VIEW_TAB_KEY = 'last_home_view_tab';
const DEFAULT_SEARCH_LIMIT = 30;
export type SearchSource = OnlineProviderId | 'local' | 'navidrome';
export type SearchReturnView = 'home' | 'player';

/** 本地和 Navidrome 能直接搜歌手，在线歌手从命中的歌曲里提取。 */
export type SearchKind = OmniSearchKind | 'artist';
export type SearchCollection = OmniCollection | LocalGridViewCollectionDescriptor | NavidromeGridViewCollectionDescriptor;

/** 在线歌手沿用单曲的目录解析，聚合歌单由原有编辑器打开，二者都不能伪装成平台歌单。 */
export type SearchCollectionResult = SearchCollection
    | { source: 'artistSong'; id: MediaId; type: 'artist'; name: string; track: UnifiedSong; coverUrl?: string }
    | { source: 'mixed'; id: string; type: 'playlist'; name: string; trackCount: number };

export type SearchExecutorDeps = {
    readLocalCollections?: (kind: Exclude<SearchKind, 'song'>) => Promise<SearchCollectionResult[]>;
    localSongs: LocalSong[];
    localLibraryCatalog?: LocalLibraryDisplayCatalog;
    t: (key: string, fallback?: string) => string;
};

type SearchExecutionResult = {
    results: UnifiedSong[];
    collections?: SearchCollectionResult[];
    /** 整批读回的曲库结果在当前搜索内切页，避免滚动时反复读取歌单。 */
    allCollections?: SearchCollectionResult[];
    hasMore: boolean;
    nextOffset: number;
};

type SearchCacheEntry = Pick<SearchExecutionResult, 'results' | 'collections' | 'allCollections'> & {
    offset: number;
    hasMore: boolean;
    scrollTop: number;
};

interface SearchNavigationState {
    homeViewTab: HomeViewTab;
    searchQuery: string;
    searchSourceTab: SearchSource;
    searchKind: SearchKind;
    searchResults: UnifiedSong[] | null;
    collectionResults: SearchCollectionResult[] | null;
    searchReturnView: SearchReturnView;
    isSearchOpen: boolean;
    isSearching: boolean;
    isLoadingMore: boolean;
    searchError: string | null;
    requestId: number;
    offset: number;
    limit: number;
    hasMore: boolean;
    scrollTop: number;
    searchCache: Record<string, SearchCacheEntry>;
    setHomeViewTab: (tab: HomeViewTab) => void;
    setSearchQuery: (query: string) => void;
    setSearchScrollTop: (scrollTop: number, cacheKey?: string) => void;
    restoreSearch: (payload: { query: string; sourceTab: SearchSource; kind?: SearchKind; returnView?: SearchReturnView; }) => void;
    hideSearchOverlay: () => void;
    /** 切换账号或停用平台时，仅作废该来源的结果、分页和在途读取。 */
    invalidateSearchSource: (source: SearchSource) => void;
    resetRuntime: (onlineProviderId?: OnlineProviderId) => void;
    followOnlineProvider: (providerId: OnlineProviderId) => void;
    submitSearch: (payload: { query?: string; sourceTab: SearchSource; kind?: SearchKind; deps: SearchExecutorDeps; returnView?: SearchReturnView; }) => Promise<boolean>;
    loadMoreSearchResults: (payload: { deps: SearchExecutorDeps; }) => Promise<void>;
}

/** 切词、切来源或切分类后，旧列表的滚动回调只能写回原来的缓存。 */
export const getSearchCacheKey = (query: string, sourceTab: SearchSource, kind: SearchKind = 'song') => (
    `${sourceTab}:${kind}:${query.trim().toLowerCase()}`
);

// 封面可能包含旧会话的鉴权参数。按来源删除整批结果，账号和凭据均不进入搜索键。
const withoutSearchSource = (cache: SearchNavigationState['searchCache'], source: SearchSource) => {
    const keys = Object.keys(cache).filter(key => key.startsWith(`${source}:`));
    if (!keys.length) return cache;
    const kept = { ...cache };
    for (const key of keys) delete kept[key];
    return kept;
};

/** 在线平台除了能搜歌，还要能打开歌手目录，才展示从歌曲提取的歌手。 */
export const getSearchKinds = (source: SearchSource): SearchKind[] => {
    if (source === 'local' || source === 'navidrome') return ['song', 'artist', 'album', 'playlist'];
    const kinds = omni.getProviderSearchKinds(source);
    if (!kinds.includes('song')) return ['song'];
    if (!omni.getProviderCapabilities(source).artists) return kinds;
    return ['song', 'artist', ...kinds.filter(kind => kind !== 'song')];
};

/** 切换来源时，目标平台不支持的分类退回歌曲。 */
export const resolveSearchKind = (source: SearchSource, kind: SearchKind): SearchKind => (
    kind === 'song' || getSearchKinds(source).includes(kind) ? kind : 'song'
);

export const resolveSearchSource = (tab: HomeViewTab | SearchSource): SearchSource => {
    if (tab === 'local' || tab === 'navidrome') {
        return tab;
    }
    if (tab !== 'playlist' && tab !== 'albums' && tab !== 'radio' && tab !== 'explore') return tab as OnlineProviderId;
    return DEFAULT_ONLINE_PROVIDER_ID;
};

export const resolveCommandPaletteSearchSource = (
    currentSong: SongResult | null,
    searchSourceTab: SearchSource,
    activeOnlineProviderId: OnlineProviderId,
): SearchSource => {
    if (currentSong && isLocalPlaybackSong(currentSong)) return 'local';
    if (currentSong && isNavidromePlaybackSong(currentSong)) return 'navidrome';
    if (currentSong || searchSourceTab === DEFAULT_ONLINE_PROVIDER_ID) return activeOnlineProviderId;
    return searchSourceTab;
};

const mapLocalSongToUnifiedSong = (
    song: LocalSong,
    catalog?: LocalLibraryDisplayCatalog,
): UnifiedSong => applyLocalLibraryEntityDisplay(buildUnifiedLocalSong({
        localSong: song,
        matchedSong: null,
        coverUrl: song.useOnlineCover ? song.onlineMetadata?.coverUrl || null : null,
        preferOnlineMetadata: false,
    }), catalog);

const searchLocalSongs = (deps: SearchExecutorDeps, query: string, limit: number, offset: number): SearchExecutionResult => {
    const lowerQuery = query.toLowerCase();
    const matches = deps.localSongs
        .filter(song => {
            const title = song.title.toLowerCase();
            const artist = [
                ...song.importedMetadata.artistNames,
                ...song.onlineMetadata?.artists.map(item => item.name) || [],
            ].join(' ').toLowerCase();
            const album = [song.importedMetadata.albumName, song.onlineMetadata?.album?.name]
                .filter(Boolean).join(' ').toLowerCase();
            return title.includes(lowerQuery) || artist.includes(lowerQuery) || album.includes(lowerQuery);
        });

    // 先切页再做实体和展示信息映射，避免首屏为整座曲库生成结果对象。
    const nextOffset = Math.min(offset + limit, matches.length);
    return {
        results: matches.slice(offset, nextOffset).map(song => mapLocalSongToUnifiedSong(song, deps.localLibraryCatalog)),
        hasMore: nextOffset < matches.length,
        nextOffset,
    };
};

const searchNavidromeSongs = async (query: string, limit: number, offset: number): Promise<SearchExecutionResult> => {
    const config = getNavidromeConfig();
    if (!config) {
        return { results: [], hasMore: false, nextOffset: offset };
    }

    const response = await navidromeApi.search(config, query, 0, 0, limit, offset);
    const results = (response.song || []).map(song => {
        const navidromeSong = navidromeApi.toNavidromeSong(config, song);
        return navidromeSong as UnifiedSong;
    });

    return {
        results,
        // search3 不给出匹配总数，只有满页才继续请求。
        hasMore: results.length >= limit,
        nextOffset: offset + results.length,
    };
};

/** 本地分组和服务器歌单都是整批读取，只在搜索首批时筛选一次。 */
const pageOfCollections = (allCollections: SearchCollectionResult[], limit: number, offset: number): SearchExecutionResult => {
    const nextOffset = Math.min(offset + limit, allCollections.length);
    const hasMore = nextOffset < allCollections.length;
    return {
        results: [], collections: allCollections.slice(offset, nextOffset), nextOffset, hasMore,
        allCollections: hasMore ? allCollections : undefined,
    };
};

const searchNavidromeCollections = async (
    kind: Exclude<SearchKind, 'song'>, query: string, limit: number, offset: number,
): Promise<SearchExecutionResult> => {
    const config = getNavidromeConfig();
    if (!config) return { results: [], collections: [], hasMore: false, nextOffset: offset };
    const cover = (id?: string) => id ? navidromeApi.getCoverArtUrl(config, id, 300) : undefined;
    if (kind === 'playlist') {
        // search3 没有歌单参数，沿用曲库读歌单的权限和可见范围。
        const text = query.toLowerCase();
        const playlists = await navidromeApi.getPlaylists(config, true);
        const matches = playlists.filter(item => [item.name, item.comment].some(name => name?.toLowerCase().includes(text)));
        return pageOfCollections(matches.map(item => ({
            source: 'navidrome', type: 'playlist', id: item.id, name: item.name, coverUrl: cover(item.coverArt),
            description: item.comment || item.owner, trackCount: item.songCount, editable: true,
            creator: item.owner ? { id: item.owner, nickname: item.owner } : undefined,
        })), limit, offset);
    }

    const collections: NavidromeGridViewCollectionDescriptor[] = [];
    if (kind === 'album') {
        const { album = [] } = await navidromeApi.search(config, query, 0, limit, 0, 0, offset);
        for (const item of album) collections.push({
            source: 'navidrome', type: 'album', id: item.id, name: item.name, coverUrl: cover(item.coverArt),
            description: item.artist, trackCount: item.songCount, albumArtist: item.artist, albumYear: item.year,
            albumGenre: item.genre, albumDuration: item.duration, editable: false,
            artists: item.artist ? [{ id: item.artistId, name: item.artist }] : undefined,
            publishedAt: item.year ? new Date(item.year, 0, 1).getTime() : undefined,
        });
    } else {
        const { artist = [] } = await navidromeApi.search(config, query, limit, 0, 0, 0, 0, offset);
        for (const item of artist) collections.push({
            source: 'navidrome', type: 'artist', id: item.id, name: item.name,
            coverUrl: cover(item.coverArt) || item.artistImageUrl, albumCount: item.albumCount, editable: false,
        });
    }
    return { results: [], collections, hasMore: collections.length >= limit, nextOffset: offset + collections.length };
};

/** 提取同一平台、名称匹配且能打开的歌手。按目录身份去重，保留原曲供点击时解析。 */
const artistsFromSongs = (providerId: OnlineProviderId, songs: UnifiedSong[], query: string, previous?: SearchCollectionResult[]) => {
    const text = query.toLowerCase();
    const seen = new Set(previous?.map(item => String(item.id || item.name)));
    const artists: SearchCollectionResult[] = [];
    for (const track of songs) {
        if (track.sourceRef?.kind !== 'online' || track.sourceRef.providerId !== providerId) continue;
        const metadata = getProviderSongMetadata(track);
        for (const artist of metadata.artists) {
            const id = artist.catalogRef?.id || artist.id;
            const key = String(id || artist.name);
            if (seen.has(key) || !artist.name.toLowerCase().includes(text) || !canResolveSongCatalogRef(track, 'artist', artist)) continue;
            seen.add(key);
            artists.push({ source: 'artistSong', type: 'artist', id, name: artist.name, track, coverUrl: metadata.coverUrl });
        }
    }
    return artists;
};

const executeSearch = async (
    query: string, source: SearchSource, kind: SearchKind, offset: number, limit: number, deps: SearchExecutorDeps,
    cached?: SearchCacheEntry,
): Promise<SearchExecutionResult> => {
    if (offset && cached?.allCollections) return pageOfCollections(cached.allCollections, limit, offset);
    if (source === 'local') {
        if (kind === 'song') return searchLocalSongs(deps, query, limit, offset);
        const collections = await deps.readLocalCollections?.(kind) ?? [];
        const text = query.toLowerCase();
        const matches = collections.filter(item => item.name.toLowerCase().includes(text)
            || ('artists' in item && item.artists?.some(artist => artist.name.toLowerCase().includes(text))));
        return pageOfCollections(matches, limit, offset);
    }

    if (source === 'navidrome') {
        return kind === 'song' ? searchNavidromeSongs(query, limit, offset)
            : searchNavidromeCollections(kind, query, limit, offset);
    }

    let result: SearchExecutionResult;
    if (kind === 'album' || kind === 'playlist') {
        const page = await omni.searchProviderCollections(source, kind, query, { limit, offset });
        result = { results: [], collections: page.items, hasMore: page.hasMore, nextOffset: page.nextOffset };
    } else {
        // 从歌曲切到歌手时优先使用已读的几页，继续翻页才请求新的歌曲。
        const page = kind === 'artist' && offset === 0 && cached
            ? { items: cached.results, hasMore: cached.hasMore, nextOffset: cached.offset }
            : await omni.searchProviderSongs(source, query, { limit, offset });
        const collections = kind === 'artist' ? artistsFromSongs(source, page.items, query, cached?.collections) : undefined;
        result = { results: kind === 'song' ? page.items : [], collections, hasMore: page.hasMore, nextOffset: page.nextOffset };
    }

    // 空页或游标未前进时停止自动续页，避免网络异常时循环请求。
    const count = result.collections?.length ?? result.results.length;
    if (result.hasMore && (!count || result.nextOffset <= offset)) {
        console.warn('[Search] 结束未推进的分页', { source, kind, offset, nextOffset: result.nextOffset, count });
        return { ...result, hasMore: false, nextOffset: offset };
    }
    return result;
};

const getInitialHomeViewTab = (): HomeViewTab => {
    if (typeof window === 'undefined') {
        return 'playlist';
    }
    const savedTab = localStorage.getItem(LAST_HOME_VIEW_TAB_KEY);
    return savedTab === 'playlist' || savedTab === 'local' || savedTab === 'albums' || savedTab === 'navidrome' || savedTab === 'radio' || savedTab === 'explore'
        ? savedTab
        : 'playlist';
};

export const useSearchNavigationStore = create<SearchNavigationState>((set, get) => ({
    homeViewTab: getInitialHomeViewTab(),
    searchQuery: '',
    searchSourceTab: DEFAULT_ONLINE_PROVIDER_ID,
    searchKind: 'song',
    searchResults: null,
    collectionResults: null,
    searchReturnView: 'home',
    isSearchOpen: false,
    isSearching: false,
    isLoadingMore: false,
    searchError: null,
    requestId: 0,
    offset: 0,
    limit: DEFAULT_SEARCH_LIMIT,
    hasMore: false,
    scrollTop: 0,
    searchCache: {},
    setHomeViewTab: (tab) => {
        if (typeof window !== 'undefined') {
            localStorage.setItem(LAST_HOME_VIEW_TAB_KEY, tab);
        }
        set({ homeViewTab: tab });
    },
    setSearchQuery: (query) => set(state => {
        if (query === state.searchQuery) return state;
        if (query.trim() === state.searchQuery.trim() || (!state.searchResults && !state.isSearching)) {
            return { searchQuery: query };
        }
        // 输入框和结果共用搜索词。编辑后让旧请求失效，防止新词从上一首歌的游标开始续页。
        return {
            searchQuery: query,
            requestId: state.requestId + 1,
            isSearching: false,
            isLoadingMore: false,
            searchResults: null,
            collectionResults: null,
            searchError: null,
            hasMore: false,
            offset: 0,
            scrollTop: 0,
        };
    }),
    setSearchScrollTop: (scrollTop, listKey) => set(state => {
        // 卸载时可能已经换词或切源，最后一次防抖写入只属于原列表。
        const currentKey = getSearchCacheKey(state.searchQuery, state.searchSourceTab, state.searchKind);
        const cacheKey = listKey ?? currentKey;
        const cached = state.searchCache[cacheKey];
        if (!cached || cached.scrollTop === scrollTop) return state;
        return {
            scrollTop: currentKey === cacheKey && state.searchResults === cached.results ? scrollTop : state.scrollTop,
            searchCache: { ...state.searchCache, [cacheKey]: { ...cached, scrollTop } },
        };
    }),
    restoreSearch: ({ query, sourceTab: requested, kind = 'song', returnView = 'home' }) => set(state => {
        // 历史记录可能指向已经停用或移除的平台。恢复只读当前平台信息，不补发查询。
        const sourceTab = requested === 'local' || requested === 'navidrome' || omni.getProviderSearchKinds(requested).length
            ? requested : omni.getActiveProviderSummary()?.providerId ?? 'local';
        const searchKind = resolveSearchKind(sourceTab, kind);
        const cached = state.searchCache[getSearchCacheKey(query, sourceTab, searchKind)];
        // 提交后导航也会立即恢复当前搜索。失败时保留重试状态，不能把上次的成功缓存盖回来。
        const sameSearch = state.searchResults !== null && state.searchQuery === query
            && state.searchSourceTab === sourceTab && state.searchKind === searchKind;
        return {
            // 历史恢复／重新打开也是新的界面意图，旧请求不能在之后抢回导航。
            requestId: state.requestId + 1,
            searchQuery: query,
            searchSourceTab: sourceTab,
            searchReturnView: returnView,
            searchKind,
            collectionResults: sameSearch ? state.collectionResults : cached?.collections ?? null,
            searchResults: sameSearch ? state.searchResults : cached?.results ?? null,
            offset: sameSearch ? state.offset : cached?.offset ?? 0,
            hasMore: sameSearch ? state.hasMore : cached?.hasMore ?? false,
            scrollTop: sameSearch ? state.scrollTop : cached?.scrollTop ?? 0,
            searchError: sameSearch ? state.searchError : null,
            isSearching: false,
            isLoadingMore: false,
            isSearchOpen: true,
        };
    }),
    hideSearchOverlay: () => set(state => {
        if (state.isSearchOpen || state.isSearching || state.isLoadingMore) {
            console.info('[Search] 关闭当前搜索', { requestId: state.requestId });
        }
        return { isSearchOpen: false, searchReturnView: 'home', isSearching: false, isLoadingMore: false, requestId: state.requestId + 1 };
    }),
    invalidateSearchSource: source => set(state => {
        const searchCache = withoutSearchSource(state.searchCache, source);
        const current = source === state.searchSourceTab;
        if (searchCache === state.searchCache && !(current && (state.searchResults || state.isSearching || state.isLoadingMore))) {
            return state;
        }
        console.info('[Search] 来源已变更，清除该来源的搜索结果', { source, current });
        if (!current) return { searchCache };
        return {
            searchCache, requestId: state.requestId + 1, searchResults: null, collectionResults: null, searchError: null,
            isSearching: false, isLoadingMore: false, hasMore: false, offset: 0, scrollTop: 0,
        };
    }),
    resetRuntime: (onlineProviderId) => set(state => ({
        // 切换在线平台时清理退出的平台，保留其他来源独立的搜索历史位置。
        searchCache: onlineProviderId && (state.searchSourceTab === 'local' || state.searchSourceTab === 'navidrome')
            ? state.searchCache : withoutSearchSource(state.searchCache, state.searchSourceTab),
        searchQuery: '',
        searchSourceTab: onlineProviderId ?? state.searchSourceTab,
        searchKind: 'song',
        collectionResults: null,
        searchResults: null,
        searchReturnView: 'home',
        isSearchOpen: false,
        isSearching: false,
        isLoadingMore: false,
        searchError: null,
        requestId: state.requestId + 1,
        offset: 0,
        hasMore: false,
        scrollTop: 0,
    })),
    // The overlay's online source is the active provider. A switch moves it through resetRuntime, but
    // the active provider also changes without one (startup, session restore, a Folium mod source going
    // away), so this keeps it in step. Local and Navidrome are left alone, and the results stay: clearing
    // them is the switch's job.
    followOnlineProvider: (providerId) => set(state => (
        state.searchSourceTab === 'local' || state.searchSourceTab === 'navidrome' || state.searchSourceTab === providerId
            ? state
            : {
                searchSourceTab: providerId,
                searchKind: 'song',
                collectionResults: null,
                searchResults: state.searchKind === 'song' ? state.searchResults : null,
                requestId: state.requestId + 1,
                isSearching: false,
                isLoadingMore: false,
                hasMore: false,
                searchError: null,
            }
    )),
    submitSearch: async ({ query, sourceTab, kind = 'song', deps, returnView = 'home' }) => {
        const trimmedQuery = (query ?? get().searchQuery).trim();
        if (!trimmedQuery) {
            return false;
        }

        const state = get();
        const searchKind = resolveSearchKind(sourceTab, kind);
        const cacheKey = getSearchCacheKey(trimmedQuery, sourceTab, searchKind);
        // 同词切换分类时直接恢复已读页及滚动位置，主动再次提交则刷新。
        if (state.isSearchOpen && state.searchKind !== searchKind && state.searchQuery.trim() === trimmedQuery && state.searchCache[cacheKey]) {
            state.restoreSearch({ query: trimmedQuery, sourceTab, kind: searchKind, returnView });
            return true;
        }
        const requestId = state.requestId + 1;
        set({
            searchKind,
            collectionResults: null,
            searchQuery: trimmedQuery,
            searchSourceTab: sourceTab,
            searchReturnView: returnView,
            isSearchOpen: true,
            isSearching: true,
            isLoadingMore: false,
            searchError: null,
            requestId,
            searchResults: null,
            offset: 0,
            hasMore: false,
            scrollTop: 0,
        });

        try {
            const songs = searchKind === 'artist' ? state.searchCache[getSearchCacheKey(trimmedQuery, sourceTab)] : undefined;
            const result = await executeSearch(trimmedQuery, sourceTab, searchKind, 0, state.limit, deps, songs);
            if (get().requestId !== requestId) {
                return false;
            }
            console.info('[Search] 首批结果已加载', { sourceTab, searchKind, count: result.collections?.length ?? result.results.length, hasMore: result.hasMore });
            set(state => ({
                searchResults: result.results,
                collectionResults: result.collections ?? null,
                hasMore: result.hasMore,
                offset: result.nextOffset,
                isSearching: false,
                searchCache: {
                    ...state.searchCache,
                    [cacheKey]: {
                        results: result.results,
                        collections: result.collections,
                        allCollections: result.allCollections,
                        hasMore: result.hasMore,
                        offset: result.nextOffset,
                        scrollTop: 0,
                    },
                },
            }));
            return true;
        } catch (error) {
            console.error('[SearchStore] submitSearch failed:', error);
            if (get().requestId !== requestId) {
                return false;
            }
            set({
                searchResults: [],
                collectionResults: [],
                hasMore: false,
                offset: 0,
                isSearching: false,
                searchError: error instanceof Error ? error.message : 'search_failed',
            });
            return true;
        }
    },
    loadMoreSearchResults: async ({ deps }) => {
        const {
            searchQuery,
            searchSourceTab,
            searchKind,
            searchResults,
            collectionResults,
            isSearchOpen,
            hasMore,
            isSearching,
            isLoadingMore,
            offset,
            limit,
        } = get();

        if (
            !isSearchOpen
            || !hasMore
            || isSearching
            || isLoadingMore
            || !searchQuery.trim()
        ) {
            return;
        }

        const requestId = get().requestId;
        set({ isLoadingMore: true, searchError: null });

        try {
            const cacheKey = getSearchCacheKey(searchQuery, searchSourceTab, searchKind);
            const cached = get().searchCache[cacheKey];
            const result = await executeSearch(searchQuery.trim(), searchSourceTab, searchKind, offset, limit, deps, cached);
            if (get().requestId !== requestId) {
                return;
            }
            console.info('[Search] 续页已加载', { searchSourceTab, searchKind, offset, count: result.collections?.length ?? result.results.length, hasMore: result.hasMore });
            set(state => {
                const results = [...(searchResults || []), ...result.results];
                const collections = result.collections && [...(collectionResults ?? []), ...result.collections];
                return {
                    searchResults: results,
                    collectionResults: collections ?? null,
                    hasMore: result.hasMore,
                    offset: result.nextOffset,
                    isLoadingMore: false,
                    searchCache: {
                        ...state.searchCache,
                        [cacheKey]: {
                            results,
                            collections,
                            allCollections: result.allCollections,
                            hasMore: result.hasMore,
                            offset: result.nextOffset,
                            scrollTop: state.scrollTop,
                        },
                    },
                };
            });
        } catch (error) {
            console.error('[SearchStore] loadMoreSearchResults failed:', error);
            if (get().requestId === requestId) {
                set({
                    isLoadingMore: false,
                    searchError: error instanceof Error ? error.message : 'search_failed',
                });
            }
        }
    },
}));
