import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import ConfirmDialog from '../../../shared/ConfirmDialog';
import { useConfirmDialog } from '../../../shared/useConfirmDialog';
import { isAndroidCar } from '../../../../android/nativeBridge';
import { useAudioSettingsStore } from '../../../../stores/useAudioSettingsStore';
import { useCarSettingsStore } from '../../../../stores/useCarSettingsStore';
import { formatByteSize } from '../../../../utils/formatByteSize';
import { Button, CopyValue, FoldedGroup, Group, Row, Select, Toggle, Value, useSettingsKitTheme, type SettingsOptionDef } from '../kit';
import { useSettingsPage, type CacheCategory } from './settingsPageContext';
import ConfigTransferRows from './storage/ConfigTransferRows';
import CarSettingsTransferRows from './storage/CarSettingsTransferRows';
import FolderWatchGroup from './storage/FolderWatchGroup';
import { BACKUP, CACHE_ROWS, CACHES, CAR_BACKUP, MEDIA, O } from './storage/options';

// src/components/modal/settings/pages/StoragePage.tsx
// The 存储与备份 page: what Folia keeps on disk and how to carry its look to another Folia. The
// song cache first (on or off, and in the desktop app where it is and how large it may grow), then
// what each kind of cache takes with a button to clear it, the watch on imported folders, and a
// folded group for copying and pasting the visual settings as a config code. The cache sizes and
// the cache folder are the settings dialog's own state. Android音频容量与清理复用车机原生store。

export const OPTIONS: SettingsOptionDef[] = [...Object.values(O), ...CACHE_ROWS.map(row => row.option)];

// Zero is "no ceiling", which is a real answer rather than a missing one, so it gets a name.
const CACHE_LIMITS_GB = [1, 2, 5, 10, 20, 50, 0];

const StoragePage: React.FC = () => {
    const { t } = useTranslation();
    const { isElectron, viewProps } = useSettingsPage();
    const { isDaylight } = useSettingsKitTheme();
    const { ask, dialog } = useConfirmDialog(isDaylight);
    const android = isAndroidCar();
    const nativeCache = useCarSettingsStore(state => state.cacheInfo);
    const nativeCacheError = useCarSettingsStore(state => state.errors.cache);
    const refreshing = useCarSettingsStore(state => state.refreshing);
    const nativeClearing = useCarSettingsStore(state => state.clearing);
    const refreshInfo = useCarSettingsStore(state => state.refreshInfo);
    const clearNativeCache = useCarSettingsStore(state => state.clearCache);
    const { cacheDirectory, cacheDirectoryIsDefault, cacheDirectoryStatus, cacheSizes, isCleaning, mediaCount, onChooseCacheDirectory, onClear } = viewProps.storage;
    const mediaCacheEnabled = useAudioSettingsStore(state => state.enableMediaCache);
    const setMediaCacheEnabled = useAudioSettingsStore(state => state.handleToggleMediaCache);
    const cacheLimitGb = useAudioSettingsStore(state => state.mediaCacheLimitGb);
    const setCacheLimitGb = useAudioSettingsStore(state => state.handleSetMediaCacheLimitGb);
    const [clearingAll, setClearingAll] = useState<'no' | 'asking' | 'running'>('no');
    const [clearFailed, setClearFailed] = useState(false);
    const busy = clearingAll === 'running' || Boolean(isCleaning) || nativeClearing || (android && refreshing);
    const nativeUsage = nativeCache ? t('car.cacheUsage', { used: formatByteSize(nativeCache.bytes), limit: formatByteSize(nativeCache.limitBytes) }) : t('car.unavailable');

    useEffect(() => { if (android) void refreshInfo(); }, [android, refreshInfo]);

    /** 原生接口负责保护正在播放和预备曲；其返回值不包含完整歌曲数，不推算首数。 */
    const clearCategory = async (category: CacheCategory) => {
        if (android && category === 'media') {
            await clearNativeCache();
            if (useCarSettingsStore.getState().errors.cache) throw new Error('Native audio cache cleanup failed');
        }
        // 原生音频成功释放后，同步清理Web中的音质元数据及历史媒体缓存。
        await onClear(category);
    };

    const clearOne = async (category: CacheCategory) => {
        if (busy) return;
        if (android && category === 'media' && !await ask({ title: t('car.clearCache'), description: t('car.clearCacheConfirm'), confirmText: t('ui.clear'), confirmVariant: 'danger' })) return;
        setClearFailed(false);
        try {
            await clearCategory(category);
        } catch (error) {
            setClearFailed(true);
            console.warn('[StoragePage] 清理缓存分类失败', { category }, error);
        }
    };

    /** 只清理本页列出的缓存，保留本地曲库、目录、会话及其他业务数据。 */
    const clearEverything = async () => {
        if (busy) return;
        setClearingAll('running');
        setClearFailed(false);
        try {
            for (const { category } of CACHE_ROWS) await clearCategory(category);
            console.info('[StoragePage] 已清理全部缓存分类', { android, categories: CACHE_ROWS.length });
        } catch (error) {
            setClearFailed(true);
            console.warn('[StoragePage] 全部缓存清理中止', error);
        } finally {
            setClearingAll('no');
        }
    };

    return (
        <>
            <Group def={MEDIA} action={android ? (
                <Button variant="quiet" disabled={refreshing || busy} onClick={() => void refreshInfo()}>{t('car.refresh')}</Button>
            ) : undefined}>
                <Row option={O.mediaCache} hint={t('options.enableMediaCacheDesc')}>
                    <Toggle checked={mediaCacheEnabled} onChange={setMediaCacheEnabled} />
                </Row>
                {isElectron && (
                    <>
                        <Row
                            option={O.cacheDirectory}
                            hint={t(cacheDirectoryIsDefault ? 'options.cacheDirectoryDefaultHint' : 'options.cacheDirectoryCustomHint')}
                        >
                            {cacheDirectory ? <CopyValue value={cacheDirectory} /> : <Value>...</Value>}
                            <Button onClick={onChooseCacheDirectory} disabled={cacheDirectoryStatus !== 'idle'}>
                                {t('options.chooseCacheDirectory')}
                            </Button>
                        </Row>
                        <Row option={O.cacheLimit} hint={t('options.mediaCacheLimitDesc')}>
                            <Select
                                value={String(cacheLimitGb)}
                                options={CACHE_LIMITS_GB.map(gigabytes => ({
                                    value: String(gigabytes),
                                    label: gigabytes === 0 ? t('options.mediaCacheLimitNone') : `${gigabytes} GB`,
                                }))}
                                onChange={value => setCacheLimitGb(Number(value))}
                            />
                        </Row>
                    </>
                )}
                <Row label={t(android ? 'car.cache' : 'options.cachedSongsCount')} hint={android ? t('car.cacheHint') : undefined}>
                    <Value>{android ? nativeUsage : `${mediaCount} · ${cacheSizes.media}`}</Value>
                </Row>
            </Group>

            <Group
                def={CACHES}
                action={(
                    <Button variant="quiet" onClick={() => setClearingAll('asking')} disabled={busy}>
                        {clearingAll === 'running' ? t('options.cacheClearing') : t('options.clearAll')}
                    </Button>
                )}
            >
                {clearFailed && <Row notice={<span role="alert">{t('options.cacheClearFailed')}</span>} />}
                {CACHE_ROWS.map(({ category, option }) => (
                    <Row key={category} option={option} hint={android && category === 'media' ? (
                        nativeCacheError ? <span role="alert">{t('car.cacheError')}</span> : t('car.cacheHint')
                    ) : undefined}>
                        <Value>{android && category === 'media' ? (nativeCache ? formatByteSize(nativeCache.bytes) : t('car.unavailable')) : cacheSizes[category]}</Value>
                        <Button onClick={() => void clearOne(category)} disabled={busy || (android && category === 'media' && !nativeCache)}>
                            {isCleaning === category || (android && category === 'media' && nativeClearing) ? t('options.cacheClearing') : t('ui.clear')}
                        </Button>
                    </Row>
                ))}
            </Group>

            <FolderWatchGroup />

            {android && (
                <Group def={CAR_BACKUP} foot={t('options.carBackupScope')}>
                    <CarSettingsTransferRows />
                </Group>
            )}

            <FoldedGroup def={BACKUP}>
                <ConfigTransferRows />
            </FoldedGroup>

            <ConfirmDialog
                isOpen={clearingAll === 'asking'}
                title={t('options.clearAll')}
                description={t(android ? 'options.confirmClearAllAndroid' : 'options.confirmClearAll')}
                confirmVariant="danger"
                isDaylight={isDaylight}
                onConfirm={() => void clearEverything()}
                onClose={() => setClearingAll('no')}
            />
            {dialog}
        </>
    );
};

export default StoragePage;
