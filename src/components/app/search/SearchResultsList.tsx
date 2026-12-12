import React, { useCallback, useEffect, useRef } from 'react';
import { isAndroidCar } from '../../../android/nativeBridge';
import { List, type ListImperativeAPI } from 'react-window';
import type { UnifiedSong } from '../../../types';
import type { MediaId } from '../../../types/onlineMusic';
import type { SearchCollection, SearchCollectionResult } from '../../../stores/useSearchNavigationStore';
import SearchResultRow from './SearchResultRow';
import SearchCollectionRow from './SearchCollectionRow';

// src/components/app/search/SearchResultsList.tsx

/** 按可见范围提前四行取下一页，虚拟列表预渲染的缓冲行不计入。 */
const REACH_END_ROWS = 4;

type SearchResultsListProps = {
    tracks: UnifiedSong[];
    collections: SearchCollectionResult[] | null;
    onOpenCollection: (collection: SearchCollection) => void;
    initialScrollTop: number;
    isDaylight: boolean;
    onScrollTopChange: (scrollTop: number) => void;
    onReachEnd?: () => void;
    onPlayTrack: (track: UnifiedSong) => void;
    onAddTrackToQueue: (track: UnifiedSong) => void;
    onOpenArtist: (track: UnifiedSong, artistName: string, artistId?: MediaId, entityId?: string) => void;
    onOpenAlbum: (track: UnifiedSong, albumName: string, albumId?: MediaId, entityId?: string) => void;
};

type RowProps = Omit<SearchResultsListProps, 'initialScrollTop' | 'onScrollTopChange' | 'onReachEnd'>;

const Row = ({ index, style, tracks, collections, onOpenCollection, ...props }: { index: number; style: React.CSSProperties } & RowProps) => (
    collections ? (
        <SearchCollectionRow collection={collections[index]} style={style} isDaylight={props.isDaylight}
            onOpenArtist={props.onOpenArtist} onOpenCollection={onOpenCollection} />
    ) : <SearchResultRow track={tracks[index]} style={style} {...props} />
);

const SearchResultsList: React.FC<SearchResultsListProps> = ({
    initialScrollTop,
    onScrollTopChange,
    onReachEnd,
    ...rowProps
}) => {
    const rowCount = rowProps.collections?.length ?? rowProps.tracks.length;
    const latestScrollTopRef = useRef(initialScrollTop);
    const commitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const restoredRef = useRef(false);

    // 只在列表容器首次就绪时恢复位置。续页可能先于滚动防抖写入完成，不能用旧位置回滚。
    const restoreScroll = useCallback((list: ListImperativeAPI | null) => {
        if (!list?.element || restoredRef.current) return;
        restoredRef.current = true;
        list.element.scrollTop = latestScrollTopRef.current;
    }, []);

    const handleRowsRendered = useCallback(({ stopIndex }: { stopIndex: number }) => {
        if (onReachEnd && rowCount > 0 && stopIndex >= rowCount - REACH_END_ROWS && !document.hidden) onReachEnd();
    }, [onReachEnd, rowCount]);

    useEffect(() => () => {
        if (commitTimerRef.current) {
            clearTimeout(commitTimerRef.current);
            onScrollTopChange(latestScrollTopRef.current);
        }
    }, [onScrollTopChange]);

    return (
        <List
            listRef={restoreScroll}
            rowCount={rowCount}
            rowHeight={isAndroidCar() ? (rowProps.collections ? 88 : 128) : 76}
            rowComponent={Row as any}
            rowProps={rowProps}
            overscanCount={6}
            className="custom-scrollbar"
            style={{ height: '100%', width: '100%' }}
            onRowsRendered={handleRowsRendered}
            onScroll={(event) => {
                latestScrollTopRef.current = event.currentTarget.scrollTop;
                if (commitTimerRef.current) {
                    clearTimeout(commitTimerRef.current);
                }
                commitTimerRef.current = setTimeout(() => {
                    commitTimerRef.current = null;
                    onScrollTopChange(latestScrollTopRef.current);
                }, 120);
            }}
        />
    );
};

export default SearchResultsList;
