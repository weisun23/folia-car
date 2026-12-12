import React from 'react';
import { ChevronRight, Disc, ListMusic, MicVocal } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { UnifiedSong } from '../../../types';
import type { MediaId } from '../../../types/onlineMusic';
import type { SearchCollection, SearchCollectionResult } from '../../../stores/useSearchNavigationStore';
import { getSizedCoverUrl } from '../../../utils/coverUrl';
import { openMixedPlaylists } from '../../mixedPlaylist/MixedPlaylistDialog';

// 分类结果复用歌曲列表的虚拟滚动，每行整块触摸进入对应的集合。

type Props = {
    collection: SearchCollectionResult;
    style: React.CSSProperties;
    isDaylight: boolean;
    onOpenArtist: (track: UnifiedSong, name: string, id?: MediaId) => void;
    onOpenCollection: (collection: SearchCollection) => void;
};

/** 歌手使用原歌曲的目录解析，保留部分平台需要二次解析的身份信息。 */
export default function SearchCollectionRow({ collection, style, isDaylight, onOpenArtist, onOpenCollection }: Props) {
    const { t } = useTranslation();
    const Icon = collection.type === 'artist' ? MicVocal : collection.type === 'album' ? Disc : ListMusic;
    const cover = 'coverUrl' in collection ? getSizedCoverUrl(collection.coverUrl, 120) : undefined;
    const count = 'trackCount' in collection && collection.trackCount != null
        ? t('home.gridBatchTrackCount', { count: collection.trackCount }) : '';
    const detail = 'source' in collection && collection.source === 'mixed' ? t('search.mixedPlaylist')
        : 'source' in collection && collection.source === 'artistSong' ? collection.track.name
            : collection.artists?.map(artist => artist.name).join(', ') || collection.creator?.nickname || collection.description;
    const open = () => {
        if ('source' in collection) {
            if (collection.source === 'mixed') return openMixedPlaylists({ initialId: collection.id });
            if (collection.source === 'artistSong') return onOpenArtist(collection.track, collection.name, collection.id);
        }
        onOpenCollection(collection);
    };
    return (
        <div style={style} className="px-2 py-1.5">
            <button type="button" data-car-touch-target onClick={open}
                className={`flex h-full w-full items-center gap-3 rounded-2xl border px-3 text-left ${isDaylight
                    ? 'border-black/5 bg-black/[0.035] hover:bg-black/[0.07]'
                    : 'border-white/[0.06] bg-white/[0.04] hover:bg-white/[0.08]'}`}>
                <span className={`grid h-12 w-12 shrink-0 place-items-center overflow-hidden bg-zinc-500/15 ${collection.type === 'artist' ? 'rounded-full' : 'rounded-xl'}`}>
                    {cover ? <img src={cover} loading="lazy" alt="" className="h-full w-full object-cover" /> : <Icon size={22} />}
                </span>
                <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{collection.name}</span>
                    {(detail || count) && <span className="mt-1 block truncate text-xs opacity-70">{[detail, count].filter(Boolean).join(' · ')}</span>}
                </span>
                <ChevronRight size={20} className="shrink-0 opacity-50" />
            </button>
        </div>
    );
}
