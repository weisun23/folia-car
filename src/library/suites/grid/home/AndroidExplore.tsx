import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Loader2, Plus, RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type ExploreSurface from '../../../../components/app/home/explore/ExploreSurface';
import { faceOf } from '../../../../components/app/home/explore/exploreFace';
import { keysOf } from '../../../../components/app/home/explore/ExploreParts';
import { listenedSongsOf, OWN_SECTION_IDS, useOwnExploreSections } from '../../../../components/app/home/explore/ownSections';
import { exploreScroll, useExploreFeedStore } from '../../../../stores/useExploreFeedStore';
import { AndroidCoverGrid } from '../shared/AndroidCoverGrid';

// 车机只挂载当前栏目。复用同一份推荐页、游标和收藏记录，不为切换栏目另发请求。
type Props = React.ComponentProps<typeof ExploreSurface> & { isInteractive?: boolean };

/** 横屏直接点选栏目，窄屏把栏目放在上方，歌曲与歌单都沿用纵向虚拟网格。 */
export default function AndroidExplore({ providerId, accountId, scope, onPlaySong, onOpenCollection, isInteractive = true }: Props) {
    const { t } = useTranslation();
    const key = `${providerId}:${scope}`;
    const keptKey = useExploreFeedStore(state => state.key);
    const feed = useExploreFeedStore(state => state.key === key ? state.feed : null);
    const { show, refresh, loadMore, loadMoreOf } = useExploreFeedStore.getState();
    const own = useOwnExploreSections(providerId, accountId);
    const sections = [...own, ...(feed?.sections ?? [])].filter(section => section.items.length);
    const [picked, setPicked] = useState(() => keptKey === key ? exploreScroll.carSection : '');
    const selected = sections.find(section => section.id === picked) ?? sections[0];
    const activeId = selected?.id;
    const currentTab = useRef<HTMLButtonElement>(null);
    const loading = !feed || feed.status === 'loading';
    const failed = feed?.status === 'error' || feed?.refreshFailed;
    const waiting = !!activeId && feed?.loadingSectionIds.includes(activeId);
    const blocked = !isInteractive || (feed?.refreshing && !OWN_SECTION_IDS.has(activeId));
    useEffect(() => {
        if (isInteractive && keptKey !== key) show(key, listenedSongsOf(providerId, accountId));
    }, [isInteractive, key, keptKey, show, providerId, accountId]);
    useLayoutEffect(() => {
        if (!activeId || keptKey !== key || !isInteractive) return;
        // 听歌后“最近播放”会插入第一项。按栏目 id 保持选择，避免把正在浏览的榜单顶走。
        exploreScroll.carSection = activeId;
        if (activeId !== picked) setPicked(activeId);
        currentTab.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }, [activeId, picked, keptKey, key, isInteractive]);
    const items = useMemo(() => {
        if (!selected) return [];
        const keys = keysOf(selected.items);
        return selected.items.map((item, index) => {
            const face = faceOf(item, t);
            return { id: keys[index], name: face.title, subtitle: face.subtitle, coverUrl: face.coverUrl || face.pictureUrl,
                rawTrack: item.kind === 'song' ? item.song : undefined };
        });
    }, [selected, t]);
    const refreshLabel = t(failed ? 'home.exploreRetry' : 'home.exploreRefresh');
    const reload = () => refresh(listenedSongsOf(providerId, accountId));
    if (!selected) return (
        <div data-explore-surface className="car-explore-empty">
            {loading ? <Loader2 aria-busy="true" className="animate-spin" /> : <>
                <span>{t(failed ? 'home.exploreFailed' : 'home.exploreEmpty')}</span>
                <button type="button" onClick={reload} className="h-12 rounded-xl border px-5">{refreshLabel}</button>
            </>}
        </div>
    );
    // “更多”只追加，换一批后换一套位置；跨平台和切账号由原推荐页清理滚动记录。
    const batchKey = `${selected.id}:${feed?.kept[selected.id]?.batch ?? 0}`;
    return (
        <div className="car-explore" data-explore-surface>
            <div className="car-explore-sections" role="group" aria-label={t('home.explore')} data-wheel-scroll-region>
                {sections.map(section => (
                    <button key={section.id} type="button" ref={section === selected ? currentTab : undefined}
                        data-car-explore-section={section.id} aria-pressed={section === selected} title={section.title}
                        onClick={() => setPicked(section.id)}>{section.title}</button>
                ))}
                {feed?.nextCursor && <button type="button" data-explore-more-sections disabled={feed.loadingMore || feed.refreshing} onClick={() => void loadMore()}>
                    {feed.loadingMore ? <Loader2 size={18} className="animate-spin" /> : <ChevronDown size={18} />}
                    {t(feed.moreFailed ? 'home.exploreRetry' : 'home.exploreMoreSections')}
                </button>}
            </div>
            <div className="car-explore-body">
                <div className="car-explore-heading">
                    <h2 className="min-w-0 truncate text-xl font-semibold">{selected.title}</h2>
                    <span data-car-explore-count className="text-sm tabular-nums opacity-70">{items.length}</span>
                    {selected.moreCursor && <button type="button" data-explore-more aria-label={t('home.exploreMore')}
                        disabled={waiting || feed?.refreshing} onClick={() => void loadMoreOf(selected.id)}>
                        {waiting ? <Loader2 size={18} className="animate-spin" /> : <Plus size={18} />}{t('home.exploreMore')}
                    </button>}
                    <button type="button" data-explore-refresh disabled={loading || feed?.refreshing} onClick={reload} aria-label={refreshLabel} title={refreshLabel}>
                        <RefreshCw size={19} className={loading || feed?.refreshing ? 'animate-spin' : ''} /><span>{refreshLabel}</span>
                    </button>
                </div>
                {failed && <div role="status" className="px-3 pb-2 text-sm">{t('home.exploreFailed')}</div>}
                <div className="min-h-0 min-w-0 flex-1" aria-busy={waiting || feed?.refreshing}
                    onScrollCapture={event => { exploreScroll.rows.set(batchKey, (event.target as HTMLElement).scrollTop); }}>
                    <AndroidCoverGrid key={batchKey} items={items} paused={!isInteractive}
                        initialScrollTop={exploreScroll.rows.get(batchKey)} onSelect={index => {
                            const item = selected.items[index];
                            if (!item || blocked) return;
                            if (item.kind === 'collection') onOpenCollection(item.collection);
                            else onPlaySong(item.song, selected.items.flatMap(entry => entry.kind === 'song' ? [entry.song] : []));
                        }} />
                </div>
            </div>
        </div>
    );
}
