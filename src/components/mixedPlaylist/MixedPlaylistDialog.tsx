import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ListMusic, Play, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { List, type RowComponentProps } from 'react-window';
import { create } from 'zustand';
import type { LocalSong, SongResult } from '../../types';
import {
    appendMixedTracks, getMixedPlaylists, mixedPlaybackQueue, refreshMixedTracks, saveMixedPlaylist,
    type MixedOrigin, type MixedPlaylist, type MixedTrack,
} from '../../services/mixedPlaylist/mixedPlaylist';
import { omni } from '../../services/onlineMusic/omni';
import { selectDisplaySong, usePlaybackStore } from '../../stores/usePlaybackStore';
import { getPlaybackSongKey } from '../../utils/appPlaybackGuards';
import { moveQueueItem } from '../../utils/queueReorder';
import ConfirmDialog from '../shared/ConfirmDialog';
import { Sheet } from '../shared/Sheet';
import TextInputDialog from '../shared/TextInputDialog';
import MixedPlaylistFileDialog from './MixedPlaylistFileDialog';

// 首页、搜索、歌单详情和播放面板共用一个车机弹层；打开时固定要添加的曲目，避免切歌后加错。
type Request = { initialId?: string; songs?: SongResult[]; name?: string; origin?: MixedOrigin };
type HostProps = { localSongs: LocalSong[]; onPlaySong: (song: SongResult, queue: SongResult[]) => void; isDaylight: boolean };
export const useMixedDialog = create<{ request: Request | null }>(() => ({ request: null }));

/** 打开管理页、指定的歌单，或给当前操作选择目标歌单。 */
export function openMixedPlaylists(request: Request = {}) {
    useMixedDialog.setState({ request });
}

const close = () => useMixedDialog.setState({ request: null });

/** 只在需要时订阅播放队列和音源变更。 */
export function MixedPlaylistDialogHost(props: HostProps) {
    const request = useMixedDialog(state => state.request);
    return request ? <MixedPlaylistDialog {...props} request={request} /> : null;
}

const button = 'flex min-h-12 shrink-0 items-center gap-2 rounded-xl bg-[var(--st-fill)] px-4 text-sm font-semibold active:bg-[var(--st-fill2)] disabled:opacity-40';
const icon = 'grid h-12 w-12 shrink-0 place-items-center rounded-xl active:bg-[var(--st-fill2)] disabled:opacity-30';

type SongRows = {
    tracks: MixedTrack[];
    playable: Map<string, SongResult>;
    busy: boolean;
    play: (song: SongResult) => void;
    change: (tracks: MixedTrack[]) => void;
};

function SongRow({ ariaAttributes, index, style, tracks, playable, busy, play, change }: RowComponentProps<SongRows>) {
    const { t } = useTranslation();
    const track = tracks[index];
    const song = playable.get(getPlaybackSongKey(track));
    const ref = track.sourceRef;
    const source = ref.kind === 'local' ? t('car.mixedLocal') : omni.getProviderLabel(ref.providerId);
    return (
        <div {...ariaAttributes} style={style} className="flex items-center border-b border-[var(--st-line)]">
            <button type="button" className="flex h-full min-w-0 flex-1 items-center gap-2 text-left disabled:opacity-60"
                disabled={busy || !song} onClick={() => song && play(song)}>
                <span className="min-w-6 text-center text-xs tabular-nums opacity-60">{index + 1}</span>
                <span className="min-w-0">
                    <span className="block truncate font-medium">{song?.name || track.name}</span>
                    <span className="block truncate text-sm opacity-70">
                        {[!song && t('car.mixedUnavailable'), source, (song ?? track).artists.map(artist => artist.name).join(', ')].filter(Boolean).join(' · ')}
                    </span>
                </span>
            </button>
            <button className={icon} aria-label={t('car.mixedUp')} disabled={busy || !index}
                onClick={() => change(moveQueueItem(tracks, index, index - 1))}><ArrowUp size={19} /></button>
            <button className={icon} aria-label={t('car.mixedDown')} disabled={busy || index === tracks.length - 1}
                onClick={() => change(moveQueueItem(tracks, index, index + 1))}><ArrowDown size={19} /></button>
            <button className={icon} aria-label={t('car.mixedRemove')} disabled={busy}
                onClick={() => change(tracks.filter((_, row) => row !== index))}><Trash2 size={18} /></button>
        </div>
    );
}

function MixedPlaylistDialog({ request, localSongs, onPlaySong, isDaylight }: HostProps & { request: Request }) {
    const { t } = useTranslation();
    const [playlists, setPlaylists] = useState<MixedPlaylist[]>([]);
    const [selectedId, setSelectedId] = useState(request.initialId);
    const [pending, setPending] = useState(request.songs);
    // 转存后留在管理页继续加歌时，后续操作不再继承最初歌单的出处。
    const transferring = pending !== undefined && pending === request.songs;
    const [dialog, setDialog] = useState<'create' | 'rename' | 'delete' | 'import' | 'export'>();
    const [busy, setBusy] = useState(true);
    const [notice, setNotice] = useState('');
    const refresh = useRef<AbortController | null>(null);
    const queue = usePlaybackStore(state => state.playQueue);
    const current = usePlaybackStore(selectDisplaySong);
    const providers = useSyncExternalStore(omni.subscribeProviders, omni.getProviderRegistryVersion);
    const selected = playlists.find(item => item.id === selectedId);
    const playable = useMemo(() => {
        const songs = selected ? mixedPlaybackQueue(selected.tracks, localSongs) : [];
        return new Map(songs.map(song => [getPlaybackSongKey(song), song]));
    }, [selected, localSongs, providers]);

    useEffect(() => {
        let active = true;
        void getMixedPlaylists().then(items => {
            if (active) setPlaylists(items);
        }).catch(error => {
            console.warn('[MixedPlaylist] 读取歌单失败', error);
            if (active) setNotice(t('car.mixedFailed'));
        }).finally(() => { if (active) setBusy(false); });
        return () => {
            active = false;
            refresh.current?.abort();
        };
    }, [t]);

    const back = () => {
        if (busy && !refresh.current) return;
        if (refresh.current) {
            refresh.current.abort();
            refresh.current = null;
            setNotice('');
            setBusy(false);
            return;
        }
        setNotice('');
        if (selected && !request.initialId) setSelectedId(undefined);
        else if (pending && !transferring) setPending(undefined);
        else close();
    };

    const persist = async (draft: MixedPlaylist, remove = false, message = '') => {
        setBusy(true);
        try {
            const next = await saveMixedPlaylist(draft, remove);
            setPlaylists(next);
            setSelectedId(remove ? undefined : draft.id);
            setPending(undefined);
            setNotice(message);
            setDialog(undefined);
        } catch (error) {
            console.warn('[MixedPlaylist] 写入歌单失败', error);
            setNotice(t('car.mixedFailed'));
        } finally {
            setBusy(false);
        }
    };

    const createPlaylist = async (name: string, tracks: MixedTrack[], origin?: MixedOrigin) => {
        const id = `mixed_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
        await persist({ id, name, tracks, origin, updatedAt: 0 }, false, t('car.mixedAdded', { count: tracks.length }));
    };

    const add = (playlist: MixedPlaylist, songs: SongResult[]) => {
        const tracks = appendMixedTracks(playlist.tracks, songs);
        const count = tracks.length - playlist.tracks.length;
        void persist({ ...playlist, tracks }, false, t('car.mixedAdded', { count }));
    };

    const update = async () => {
        if (!selected?.origin || busy) return;
        const controller = new AbortController();
        refresh.current = controller;
        setBusy(true);
        setNotice(t('playlist.loading'));
        try {
            const tracks = await refreshMixedTracks(selected, controller.signal);
            if (controller.signal.aborted) return;
            refresh.current = null;
            const count = tracks.length - selected.tracks.length;
            await persist({ ...selected, tracks }, false, t('car.mixedAdded', { count }));
        } catch (error) {
            if (controller.signal.aborted) return;
            refresh.current = null;
            setBusy(false);
            setNotice(t('car.mixedRefreshFailed'));
            console.warn('[MixedPlaylist] 原歌单更新失败', { providerId: selected.origin.providerId }, error);
        }
    };

    const play = (song: SongResult) => {
        close();
        onPlaySong(song, Array.from(playable.values()));
    };
    const first = playable.values().next().value;
    const subtitle = selected
        ? [`${selected.tracks.length} ${t('playlist.tracks')}`, selected.origin?.name].filter(Boolean).join(' · ')
        : pending ? t('car.mixedChoose', { count: pending.length }) : t('car.mixedHint');
    return (
        <>
            <Sheet isOpen body="fill" size="l" isDaylight={isDaylight} onClose={back}
                title={selected?.name ?? t('car.mixedTitle')} subtitle={<span className="block truncate">{subtitle}</span>}
                titleLead={selected || pending
                    ? <button className={icon} aria-label={t('libraryTui.back')} onClick={back}><ChevronLeft /></button>
                    : <ListMusic size={22} />}>
                {notice && <p role="status" className="shrink-0 pb-2 text-sm text-[color:var(--st-t2)]">{notice}</p>}
                {selected ? (
                    <>
                        <div className="flex shrink-0 gap-2 overflow-x-auto whitespace-nowrap pb-3">
                            <button className={button} disabled={busy || !first} onClick={() => first && play(first)}>
                                <Play size={17} />{t('playlist.playAll')}
                            </button>
                            {current && <button className={button} disabled={busy} onClick={() => add(selected, [current])}>
                                {t('car.mixedCurrent')}
                            </button>}
                            {!!queue.length && <button className={button} disabled={busy} onClick={() => add(selected, queue)}>
                                {t('car.mixedQueue')}
                            </button>}
                            {selected.origin && <button className={button} disabled={busy} onClick={() => void update()}>
                                {t('car.mixedUpdate')}
                            </button>}
                            <button className={button} disabled={busy || !selected.tracks.length}
                                onClick={() => void persist({ ...selected, tracks: [...selected.tracks].sort((a, b) => a.addedAt - b.addedAt) })}>
                                {t('car.mixedOrder')}
                            </button>
                            <button className={button} disabled={busy} onClick={() => setDialog('export')}>{t('car.mixedExport')}</button>
                            <button className={button} disabled={busy} onClick={() => setDialog('rename')}>{t('car.mixedRename')}</button>
                            <button className={button} disabled={busy} onClick={() => setDialog('delete')}>{t('localMusic.deletePlaylist')}</button>
                        </div>
                        {selected.tracks.length ? (
                            <List className="st-scroll" rowCount={selected.tracks.length} rowHeight={68} rowComponent={SongRow}
                                rowProps={{ tracks: selected.tracks, playable, busy, play, change: tracks => void persist({ ...selected, tracks }) }}
                                style={{ minHeight: 0, flex: 1, width: '100%' }} />
                        ) : <p className="py-6 text-center opacity-70">{t('car.mixedEmpty')}</p>}
                    </>
                ) : (
                    <>
                        <div className="flex shrink-0 gap-2 overflow-x-auto whitespace-nowrap pb-3">
                            <button className={button} disabled={busy} onClick={() => setDialog('create')}>{t('localMusic.createPlaylist')}</button>
                            {!pending && <>
                                <button className={button} disabled={busy} onClick={() => setDialog('import')}>{t('localMusic.importPlaylist')}</button>
                                {!!queue.length && <button className={button} disabled={busy} onClick={() => setPending(queue)}>{t('car.mixedQueue')}</button>}
                                {current && <button className={button} disabled={busy} onClick={() => setPending([current])}>{t('car.mixedCurrent')}</button>}
                            </>}
                        </div>
                        <div className="st-scroll min-h-0 flex-1 overflow-y-auto">
                            {playlists.map(item => (
                                <button key={item.id} disabled={busy} className="flex min-h-16 w-full items-center gap-3 rounded-xl px-3 text-left active:bg-[var(--st-fill)]"
                                    onClick={() => pending ? add(item, pending) : setSelectedId(item.id)}>
                                    <ListMusic size={20} />
                                    <span className="min-w-0 flex-1 truncate">{item.name}</span>
                                    <span className="text-sm opacity-70">{item.tracks.length} {t('playlist.tracks')}</span>
                                    <ChevronRight size={20} />
                                </button>
                            ))}
                            {!playlists.length && <p className="py-6 text-center opacity-70">
                                {busy ? t('playlist.loading') : t('localMusic.noPlaylistsFound')}
                            </p>}
                        </div>
                    </>
                )}
            </Sheet>
            <TextInputDialog isOpen={dialog === 'create' || dialog === 'rename'} onClose={() => setDialog(undefined)}
                title={dialog === 'rename' ? t('car.mixedRename') : t('localMusic.createPlaylist')}
                initialValue={selected?.name ?? (transferring ? request.name : '')}
                placeholder={t('localMusic.enterPlaylistName')} isDaylight={isDaylight}
                onConfirm={name => selected ? persist({ ...selected, name })
                    : createPlaylist(name, appendMixedTracks([], pending ?? []), transferring ? request.origin : undefined)} />
            <ConfirmDialog isOpen={dialog === 'delete'} onClose={() => setDialog(undefined)} isDaylight={isDaylight}
                title={t('localMusic.deletePlaylist')} description={selected?.name} confirmVariant="danger"
                onConfirm={() => {
                    setDialog(undefined);
                    if (selected) void persist(selected, true);
                }} />
            {(dialog === 'import' || dialog === 'export') && (
                <MixedPlaylistFileDialog playlist={selected} localSongs={localSongs} isDaylight={isDaylight}
                    onClose={() => setDialog(undefined)} onImport={createPlaylist} />
            )}
        </>
    );
}
