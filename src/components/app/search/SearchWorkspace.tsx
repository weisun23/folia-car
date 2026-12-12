import React, { useCallback, useEffect, useMemo } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, Loader2, Search, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import type { Theme, UnifiedSong } from '../../../types';
import type { MediaId } from '../../../types/onlineMusic';
import {
    getSearchCacheKey,
    getSearchKinds,
    type SearchCollection,
    type SearchKind,
    type SearchSource,
    useSearchNavigationStore,
} from '../../../stores/useSearchNavigationStore';
import SearchResultsList from './SearchResultsList';
import { useMixedDialog } from '../../mixedPlaylist/MixedPlaylistDialog';
import { useCollectionNavigationStore } from '../../../stores/useCollectionNavigationStore';
import { useSettingsModalStore } from '../../../stores/useSettingsModalStore';
import { useOnlineProviderAccountStore } from '../../../stores/useOnlineProviderAccountStore';
import { omni } from '../../../services/onlineMusic/omni';
import { isAndroidCar } from '../../../android/nativeBridge';

// src/components/app/search/SearchWorkspace.tsx

type SearchWorkspaceProps = {
    theme: Theme;
    isDaylight: boolean;
    onClose: () => void;
    onSubmitSearch: (source?: SearchSource, kind?: SearchKind) => void;
    onOpenCollection: (collection: SearchCollection) => void;
    onLoadMore: () => void;
    onPlayTrack: (track: UnifiedSong) => void;
    onAddTrackToQueue: (track: UnifiedSong) => void;
    onOpenArtist: (track: UnifiedSong, artistName: string, artistId?: MediaId, entityId?: string) => void;
    onOpenAlbum: (track: UnifiedSong, albumName: string, albumId?: MediaId, entityId?: string) => void;
    /**
     * 渲染前把结果重新套上当前的展示数据（本地曲目的歌手 / 专辑实体）。store 里的结果是提交那一刻的快照，
     * 本地曲库的实体目录在导入后要晚一拍才加载完，那之前搜到的行没有专辑、歌手链接是灰的；
     * 不在这里按当前目录重算，它们会一直停在那个状态，直到重新搜索。
     */
    resolveTrackDisplay?: (track: UnifiedSong) => UnifiedSong;
};

const SearchWorkspace: React.FC<SearchWorkspaceProps> = ({
    theme,
    isDaylight,
    onClose,
    onSubmitSearch,
    onLoadMore,
    onPlayTrack,
    onAddTrackToQueue,
    onOpenArtist,
    onOpenAlbum,
    onOpenCollection,
    resolveTrackDisplay,
}) => {
    const { t } = useTranslation();
    const isCar = isAndroidCar();
    const {
        searchQuery,
        searchSourceTab,
        searchKind,
        collectionResults,
        searchResults,
        isSearchOpen,
        isSearching,
        isLoadingMore,
        searchError,
        hasMore,
        setSearchQuery,
        setSearchScrollTop,
    } = useSearchNavigationStore(useShallow(state => ({
        searchQuery: state.searchQuery,
        searchSourceTab: state.searchSourceTab,
        searchKind: state.searchKind,
        collectionResults: state.collectionResults,
        searchResults: state.searchResults,
        isSearchOpen: state.isSearchOpen,
        isSearching: state.isSearching,
        isLoadingMore: state.isLoadingMore,
        searchError: state.searchError,
        hasMore: state.hasMore,
        setSearchQuery: state.setSearchQuery,
        setSearchScrollTop: state.setSearchScrollTop,
    })));
    const searchKey = getSearchCacheKey(searchQuery, searchSourceTab, searchKind);
    const kinds = useMemo(() => getSearchKinds(searchSourceTab), [searchSourceTab]);
    const online = searchSourceTab !== 'local' && searchSourceTab !== 'navidrome';
    const getKindLabel = (kind: SearchKind) => t(kind === 'artist' && online ? 'search.artistFromSongs' : `search.kind.${kind}`);
    const placeholder = searchKind === 'song' ? t('search.placeholder') : t('search.find', { kind: getKindLabel(searchKind) });
    const resultCount = searchKind === 'song' ? searchResults?.length ?? 0 : collectionResults?.length ?? 0;
    const saveScroll = useCallback((top: number) => setSearchScrollTop(top, searchKey), [searchKey, setSearchScrollTop]);
    const results = useMemo(() => {
        const raw = searchResults || [];
        return resolveTrackDisplay ? raw.map(resolveTrackDisplay) : raw;
    }, [resolveTrackDisplay, searchResults]);
    const activeOnlineProviderId = useOnlineProviderAccountStore(state => state.activeProviderId);
    const sources = useMemo<SearchSource[]>(() => [activeOnlineProviderId, 'local', 'navidrome'], [activeOnlineProviderId]);
    const hasCollection = useCollectionNavigationStore(state => Boolean(state.snapshot?.stack.length));
    const settingsOpen = useSettingsModalStore(state => state.settingsModalState.isOpen);
    const mixedOpen = useMixedDialog(state => Boolean(state.request));
    const active = isSearchOpen && !hasCollection && !settingsOpen && !mixedOpen;
    const selectSearch = (source: SearchSource, kind: SearchKind) => {
        if (source === searchSourceTab && kind === searchKind) return;
        if (!searchQuery.trim()) {
            // 先选择范围再输入时只切换状态，避免空词请求。
            const { restoreSearch, searchReturnView } = useSearchNavigationStore.getState();
            restoreSearch({ query: '', sourceTab: source, kind, returnView: searchReturnView });
        } else {
            onSubmitSearch(source, kind);
        }
    };
    const getSourceLabel = (source: SearchSource) => {
        if (source === 'local') return t('search.sourceLocal');
        if (source === 'navidrome') return t('search.sourceNavidrome');
        return omni.getProviderLabel(source);
    };

    useEffect(() => {
        if (!active) return;
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                onClose();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [active, onClose]);

    return (
        <AnimatePresence>
            {isSearchOpen && (
                <motion.section
                    data-car-search-workspace
                    initial={{ opacity: 0, y: 28 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 28 }}
                    className={`fixed inset-0 flex flex-col overflow-hidden px-3 sm:px-6 ${isCar ? 'py-2' : 'py-4 sm:py-6'} ${
                        hasCollection ? 'z-[5]' : 'z-50'
                    }`}
                    style={{
                        color: theme.primaryColor,
                        backgroundColor: isCar ? theme.backgroundColor : isDaylight ? 'rgba(250,250,250,0.96)' : 'rgba(8,8,10,0.94)',
                        backdropFilter: isCar ? 'none' : 'blur(24px)',
                    }}
                >
                    <header className={`mx-auto flex w-full max-w-5xl shrink-0 flex-col ${isCar ? 'gap-1.5' : 'gap-3'}`}>
                        <div className="flex items-center gap-3">
                            <form
                                className={`relative flex min-w-0 flex-1 items-center rounded-2xl border ${
                                    isDaylight ? 'border-black/10 bg-black/[0.04]' : 'border-white/10 bg-white/[0.05]'
                                }`}
                                onSubmit={(event) => {
                                    event.preventDefault();
                                    if (isSearching || !searchQuery.trim()) return;
                                    if (isCar) event.currentTarget.querySelector('input')?.blur();
                                    onSubmitSearch(searchSourceTab, searchKind);
                                }}
                            >
                                {isSearching ? (
                                    <Loader2 className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin opacity-50" />
                                ) : (
                                    <Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 opacity-45" />
                                )}
                                <input
                                    value={searchQuery}
                                    onChange={event => setSearchQuery(event.target.value)}
                                    placeholder={placeholder}
                                    aria-label={placeholder}
                                    enterKeyHint="search"
                                    className="min-w-0 flex-1 bg-transparent py-3.5 pl-11 pr-4 text-sm outline-none"
                                    autoFocus={!isCar || !searchQuery.trim()}
                                />
                                {isCar && (
                                    <button
                                        type="submit"
                                        data-car-touch-target
                                        disabled={isSearching || !searchQuery.trim()}
                                        className="shrink-0 rounded-2xl px-4 text-sm font-medium disabled:opacity-50"
                                        style={{ backgroundColor: theme.accentColor, color: theme.backgroundColor }}
                                    >
                                        {t('localMusic.search')}
                                    </button>
                                )}
                            </form>
                            <button
                                type="button"
                                data-car-touch-target
                                onClick={onClose}
                                className={`rounded-full p-3 ${
                                    isDaylight ? 'bg-black/5 hover:bg-black/10' : 'bg-white/10 hover:bg-white/15'
                                }`}
                                aria-label={t('ui.backToHome')}
                            >
                                <X size={20} />
                            </button>
                        </div>

                        <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
                            <nav aria-label={t('search.sources')} className="flex gap-1 overflow-x-auto sm:shrink-0">
                                {sources.map(source => (
                                    <button
                                        type="button"
                                        key={source}
                                        data-car-touch-target
                                        aria-pressed={source === searchSourceTab}
                                        onClick={() => selectSearch(source, searchKind)}
                                        className="shrink-0 rounded-full px-3 py-2 text-sm font-medium hover:bg-current/5"
                                        style={source === searchSourceTab
                                            ? { backgroundColor: theme.accentColor, color: theme.backgroundColor }
                                            : { opacity: 0.72 }}
                                    >
                                        {getSourceLabel(source)}
                                    </button>
                                ))}
                            </nav>
                            <nav aria-label={t('search.kinds')} className="flex min-w-0 gap-1 overflow-x-auto sm:border-l sm:border-current/15 sm:pl-3">
                                {kinds.map(kind => (
                                    <button
                                        type="button"
                                        key={kind}
                                        data-car-touch-target
                                        data-search-kind={kind}
                                        aria-pressed={kind === searchKind}
                                        onClick={() => selectSearch(searchSourceTab, kind)}
                                        className={`shrink-0 border-b-2 px-3 py-2 text-sm font-medium ${kind === searchKind
                                            ? 'border-current' : 'border-transparent opacity-65 hover:opacity-100'}`}
                                    >
                                        {getKindLabel(kind)}
                                    </button>
                                ))}
                            </nav>
                        </div>
                    </header>

                    <div className={`mx-auto min-h-0 w-full max-w-5xl flex-1 ${isCar ? 'mt-1' : 'mt-3'}`}>
                        {isSearching ? (
                            <div className="flex h-full items-center justify-center">
                                <Loader2 className="h-9 w-9 animate-spin opacity-45" />
                            </div>
                        ) : searchError && resultCount === 0 ? (
                            <div className="flex h-full flex-col items-center justify-center gap-3 text-center opacity-65">
                                <AlertCircle size={32} />
                                <p>{t('search.error')}</p>
                                <button
                                    type="button"
                                    data-car-touch-target
                                    onClick={() => onSubmitSearch(searchSourceTab, searchKind)}
                                    className="rounded-full border border-current/15 px-4 py-2 text-sm"
                                >
                                    {t('search.retry')}
                                </button>
                            </div>
                        ) : resultCount === 0 ? (
                            <div className="flex h-full items-center justify-center text-sm opacity-50">
                                {searchResults === null || !searchQuery.trim() ? placeholder : t('home.noResults')}
                            </div>
                        ) : (
                            <div className="flex h-full flex-col">
                                <div className="min-h-0 flex-1">
                                    <SearchResultsList
                                        key={searchKey}
                                        tracks={results}
                                        collections={collectionResults}
                                        onOpenCollection={onOpenCollection}
                                        initialScrollTop={useSearchNavigationStore.getState().scrollTop}
                                        isDaylight={isDaylight}
                                        onScrollTopChange={saveScroll}
                                        onReachEnd={active && hasMore && !isLoadingMore && !searchError ? onLoadMore : undefined}
                                        onPlayTrack={onPlayTrack}
                                        onAddTrackToQueue={onAddTrackToQueue}
                                        onOpenArtist={onOpenArtist}
                                        onOpenAlbum={onOpenAlbum}
                                    />
                                </div>
                                {searchError ? (
                                    <div className="flex shrink-0 items-center justify-end gap-3 py-1 text-sm">
                                        <span className="opacity-60">{t('search.error')}</span>
                                        <button
                                            type="button"
                                            data-car-touch-target
                                            disabled={isLoadingMore}
                                            onClick={onLoadMore}
                                            className="rounded-full border border-current/15 px-4 py-2 disabled:opacity-50"
                                        >
                                            {t('search.retry')}
                                        </button>
                                    </div>
                                ) : hasMore && (
                                    <div className="flex shrink-0 justify-end py-1">
                                        <button
                                            type="button"
                                            data-car-touch-target
                                            disabled={isLoadingMore}
                                            onClick={onLoadMore}
                                            className={`rounded-full border px-5 py-2 text-sm disabled:opacity-50 ${
                                                isDaylight
                                                    ? 'border-black/10 bg-black/5 hover:bg-black/10'
                                                    : 'border-white/10 bg-white/5 hover:bg-white/10'
                                            }`}
                                        >
                                            {isLoadingMore ? t('localMusic.searching') : t('home.loadMore')}
                                        </button>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </motion.section>
            )}
        </AnimatePresence>
    );
};

export default SearchWorkspace;
