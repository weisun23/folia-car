import React, { useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { List, type RowComponentProps } from 'react-window';
import { Sheet, SheetButton } from '../../../../components/shared/Sheet';
import { LOCAL_MUSIC_UPDATED_EVENT } from '../../../../services/localMusicService';
import { reorderLocalPlaylistSongs } from '../../../../services/localPlaylistService';
import type { SongResult, UnifiedSong } from '../../../../types';
import { moveQueueItem } from '../../../../utils/queueReorder';

// 车机本地自建歌单的排序弹层。沿用歌单当前筛选范围，确认前只改草稿。

type Props = { playlistId: string; tracks: SongResult[]; isDaylight: boolean };
type RowProps = { draft: SongResult[]; saving: boolean; move: (from: number, to: number) => void };
const arrow = 'grid h-12 w-12 shrink-0 place-items-center rounded-xl active:bg-[var(--st-fill2)] disabled:opacity-30';

function OrderRow({ ariaAttributes, index, style, draft, saving, move }: RowComponentProps<RowProps>) {
    const { t } = useTranslation();
    const track = draft[index];
    return (
        <div {...ariaAttributes} style={style} className="flex items-center gap-2 border-b border-[var(--st-line)]">
            <span className="min-w-6 text-center text-sm tabular-nums opacity-70">{index + 1}</span>
            <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{track.name}</div>
                <div className="truncate text-sm opacity-70">{track.artists.map(artist => artist.name).join(', ')}</div>
            </div>
            <button type="button" className={arrow} aria-label={t('car.mixedUp')} disabled={saving || index === 0}
                onClick={() => move(index, index - 1)}><ArrowUp size={21} /></button>
            <button type="button" className={arrow} aria-label={t('car.mixedDown')} disabled={saving || index === draft.length - 1}
                onClick={() => move(index, index + 1)}><ArrowDown size={21} /></button>
        </div>
    );
}

/** 仅在本地自建歌单的列表里挂载，长歌单始终只渲染可见行。 */
export function LocalPlaylistOrderButton({ playlistId, tracks, isDaylight }: Props) {
    const { t } = useTranslation();
    const [draft, setDraft] = useState<SongResult[] | null>(null);
    const [saving, setSaving] = useState(false);
    const [failed, setFailed] = useState(false);
    const save = async () => {
        if (!draft || saving) return;
        setSaving(true);
        setFailed(false);
        try {
            const ids = draft.map(track => (track as UnifiedSong).localRef?.songId ?? '');
            const updated = await reorderLocalPlaylistSongs(playlistId, ids);
            if (!updated) {
                setFailed(true);
                return;
            }
            console.info('[LocalPlaylist] 已保存本地歌单顺序', { count: ids.length });
            setDraft(null);
            window.dispatchEvent(new CustomEvent(LOCAL_MUSIC_UPDATED_EVENT));
        } catch (error) {
            console.error('[LocalPlaylist] 保存本地歌单顺序失败', { count: draft.length }, error);
            setFailed(true);
        } finally {
            setSaving(false);
        }
    };
    return (
        <>
            <button type="button" disabled={tracks.length < 2} onClick={() => { setFailed(false); setDraft(tracks); }}
                className="flex min-h-12 items-center gap-2 rounded-full bg-zinc-500/15 px-3 text-sm font-semibold disabled:opacity-40">
                <ArrowUpDown size={18} />{t('localMusic.sortSongs')}
            </button>
            {draft && (
                <Sheet isOpen size="l" body="fill" title={t('localMusic.sortSongs')} isDaylight={isDaylight}
                    onClose={() => setDraft(null)} closeDisabled={saving}
                    footerNote={failed && <span role="alert">{t('car.mixedFailed')}</span>}
                    footer={<>
                        <SheetButton disabled={saving} onClick={() => setDraft(null)}>{t('localMusic.cancel')}</SheetButton>
                        <SheetButton variant="primary" disabled={saving || draft === tracks} onClick={() => void save()}>
                            {t('localMusic.save')}
                        </SheetButton>
                    </>}>
                    <List className="st-scroll" rowCount={draft.length} rowHeight={68} rowComponent={OrderRow}
                        rowProps={{ draft, saving, move: (from, to) => setDraft(moveQueueItem(draft, from, to)) }}
                        style={{ minHeight: 0, flex: 1, width: '100%' }} />
                </Sheet>
            )}
        </>
    );
}
