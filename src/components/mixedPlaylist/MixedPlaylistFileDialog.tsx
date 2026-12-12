import React, { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FoliaCar } from '../../android/nativeBridge';
import type { LocalSong } from '../../types';
import type { MixedPlaylist, MixedTrack } from '../../services/mixedPlaylist/mixedPlaylist';
import { exportMixedPlaylist, MIXED_FILE_BYTES, parseMixedPlaylist } from '../../services/mixedPlaylist/mixedPlaylistFile';
import { copyText } from '../../utils/system/clipboard';
import { Sheet, SheetButton } from '../shared/Sheet';

// 车机以系统文档选择器读写 JSON。没有文件管理器时可手动粘贴和复制，导入先预览再写入。
type Props = {
    playlist?: MixedPlaylist;
    localSongs: LocalSong[];
    isDaylight: boolean;
    onClose: () => void;
    onImport: (name: string, tracks: MixedTrack[]) => Promise<void>;
};

export default function MixedPlaylistFileDialog({ playlist, localSongs, isDaylight, onClose, onImport }: Props) {
    const { t } = useTranslation();
    const input = useRef<HTMLInputElement>(null);
    const [json, setJson] = useState('');
    const [preview, setPreview] = useState<ReturnType<typeof parseMixedPlaylist>>();
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState('');
    const exported = useMemo(() => {
        if (!playlist) return;
        try {
            return exportMixedPlaylist(playlist, localSongs);
        } catch (error) {
            console.warn('[MixedPlaylist] 生成歌单文件失败', error);
            return null;
        }
    }, [playlist, localSongs]);

    const run = async (action: () => Promise<void>) => {
        if (busy) return;
        setBusy(true);
        setNotice('');
        try {
            await action();
        } catch (error) {
            console.warn('[MixedPlaylist] 文件操作失败', { exporting: Boolean(playlist) }, error);
            setNotice(t(playlist ? 'car.mixedFailed' : 'car.mixedInvalid'));
        } finally {
            setBusy(false);
        }
    };
    const read = (file?: File) => run(async () => {
        setPreview(undefined);
        if (file && file.size > MIXED_FILE_BYTES) throw new Error('Playlist too large');
        const result = parseMixedPlaylist(file ? await file.text() : json, localSongs);
        setPreview(result);
    });
    const save = () => run(async () => {
        if (!exported || !playlist) return;
        const { saved } = await FoliaCar.saveJsonDocument({ name: 'Folia.folia-playlist.json', json: exported.json });
        if (saved) setNotice(t('localMusic.playlistExportSuccess', { name: playlist.name }));
    });
    return (
        <Sheet isOpen isDaylight={isDaylight} onClose={onClose} closeDisabled={busy}
            title={t(playlist ? 'car.mixedExport' : 'localMusic.importPlaylist')} subtitle={t('car.mixedFileHint')}
            footer={exported ? <>
                <SheetButton disabled={busy} onClick={() => void run(async () => {
                    await copyText(exported.json);
                    setNotice(t('car.mixedCopied'));
                })}>{t('car.mixedCopy')}</SheetButton>
                <SheetButton variant="primary" disabled={busy} onClick={() => void save()}>{t('localMusic.save')}</SheetButton>
            </> : !playlist && <>
                <SheetButton disabled={busy} onClick={() => input.current?.click()}>{t('car.mixedFile')}</SheetButton>
                {preview ? (
                    <SheetButton variant="primary" disabled={busy} onClick={() => void run(async () => {
                        await onImport(preview.name, preview.tracks);
                        onClose();
                    })}>{t('localMusic.importPlaylist')}</SheetButton>
                ) : (
                    <SheetButton variant="primary" disabled={busy || !json.trim()} onClick={() => void read()}>
                        {t('car.mixedPreview')}
                    </SheetButton>
                )}
            </>}>
            {notice && <p role="status" className="mb-3 text-sm">{notice}</p>}
            {exported === null ? <p>{t('car.mixedFailed')}</p> : playlist && exported ? (
                <p>{t('car.mixedFileSummary', { name: playlist.name, count: playlist.tracks.length - exported.skipped, skipped: exported.skipped })}</p>
            ) : (
                <>
                    <input ref={input} type="file" className="hidden" accept=".json,application/json" onChange={event => {
                        const file = event.target.files?.[0];
                        event.target.value = '';
                        if (file) void read(file);
                    }} />
                    {preview ? (
                        <p>{t('car.mixedFileSummary', { name: preview.name, count: preview.tracks.length, skipped: preview.skipped })}</p>
                    ) : (
                        <textarea value={json} onChange={event => setJson(event.target.value)} disabled={busy} rows={4}
                            placeholder={t('car.mixedPaste')} maxLength={MIXED_FILE_BYTES} spellCheck={false}
                            className="w-full rounded-xl bg-[var(--st-fill)] p-3 text-sm" />
                    )}
                </>
            )}
        </Sheet>
    );
}
