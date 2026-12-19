import React, { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { RefreshCw } from 'lucide-react';
import { Button, CopyButton, Group, Row, Select, Toggle, Value, option, useSettingsKitTheme, type SettingsGroupDef } from '../components/modal/settings/kit';
import { useConfirmDialog } from '../components/shared/useConfirmDialog';
import { useAudioSettingsStore } from '../stores/useAudioSettingsStore';
import { useCarSettingsStore } from '../stores/useCarSettingsStore';
import { formatByteSize } from '../utils/formatByteSize';
import { isAndroidCar } from './nativeBridge';
import CarPerformanceCheck from './CarPerformanceCheck';
import CarUpdateRow from './CarUpdateRow';

// 沿用官方设置的视觉与控件；原生数值只在用户打开本组时读取，不后台轮询。
const CAR: SettingsGroupDef = { id: 'carSettings', titleKey: 'car.settings', available: isAndroidCar };
const O = {
    update: option(CAR, 'carUpdate', 'car.updateTitle'),
    autoStart: option(CAR, 'carAutoStart', 'car.autoStart'),
    showOnStart: option(CAR, 'carShowOnStart', 'car.showOnStart'),
    autoResume: option(CAR, 'carAutoResume', 'car.autoResume'),
    cache: option(CAR, 'carCache', 'car.cache'),
    coverLoading: option(CAR, 'carCoverLoadConcurrency', 'car.coverLoadConcurrency'),
    performance: option(CAR, 'carPerformance', 'car.perfTitle'),
    diagnostics: option(CAR, 'carDiagnostics', 'car.diagnostics'),
};
export const CAR_OPTIONS = Object.values(O);

/** 车机启动、缓存和设备诊断的设置组。 */
const CarSettingsGroup: React.FC = () => {
    const { t } = useTranslation();
    const { isDaylight } = useSettingsKitTheme();
    const { ask, dialog } = useConfirmDialog(isDaylight);
    const preferences = useCarSettingsStore(state => state.preferences);
    const errors = useCarSettingsStore(state => state.errors);
    const saving = useCarSettingsStore(state => state.saving);
    const refreshing = useCarSettingsStore(state => state.refreshing);
    const clearing = useCarSettingsStore(state => state.clearing);
    const cacheInfo = useCarSettingsStore(state => state.cacheInfo);
    const deviceInfo = useCarSettingsStore(state => state.deviceInfo);
    const initialize = useCarSettingsStore(state => state.initialize);
    const setPreferences = useCarSettingsStore(state => state.setPreferences);
    const refreshInfo = useCarSettingsStore(state => state.refreshInfo);
    const clearCache = useCarSettingsStore(state => state.clearCache);
    const coverLoadConcurrency = useCarSettingsStore(state => state.coverLoadConcurrency);
    const setCoverLoadConcurrency = useCarSettingsStore(state => state.setCoverLoadConcurrency);
    const autoResume = useAudioSettingsStore(state => state.autoPlayOnLaunch);
    const setAutoResume = useAudioSettingsStore(state => state.handleToggleAutoPlayOnLaunch);

    useEffect(() => { void initialize(); void refreshInfo(); }, [initialize, refreshInfo]);

    const confirmClearCache = async () => {
        if (await ask({ title: t('car.clearCache'), description: t('car.clearCacheConfirm'), confirmText: t('ui.clear'), confirmVariant: 'danger' })) {
            await clearCache();
        }
    };
    const diagnostics = deviceInfo ? JSON.stringify(deviceInfo, null, 2) : '';

    return (
        <Group def={CAR} foot={t('car.systemLimitHint')} action={(
            <Button variant="quiet" icon={RefreshCw} disabled={refreshing || saving} onClick={() => { void initialize(); void refreshInfo(); }}>
                {t('car.refresh')}
            </Button>
        )}>
            <CarUpdateRow option={O.update} versionName={deviceInfo?.versionName} versionCode={deviceInfo?.versionCode} />
            {errors.preferences && <Row notice={<span role="alert">{t('car.preferencesError')}</span>} />}
            <Row option={O.autoStart} hint={t('car.autoStartHint')} disabled={!preferences || saving}>
                <Toggle checked={preferences?.autoStart ?? false} onChange={autoStart => void setPreferences({ autoStart })} />
            </Row>
            <Row option={O.showOnStart} hint={t('car.showOnStartHint')} disabled={!preferences || saving}>
                <Toggle checked={preferences?.showOnStart ?? false} onChange={showOnStart => void setPreferences({ showOnStart })} />
            </Row>
            <Row option={O.autoResume} hint={t('car.autoResumeHint')} disabled={!preferences || saving}>
                <Toggle checked={autoResume} onChange={setAutoResume} />
            </Row>
            <Row option={O.coverLoading} hint={t('car.coverLoadConcurrencyHint')}>
                <Select value={String(coverLoadConcurrency)} options={Array.from({ length: 16 }, (_, index) => ({ value: String(index + 1), label: String(index + 1) }))} onChange={value => setCoverLoadConcurrency(Number(value))} />
            </Row>
            <CarPerformanceCheck option={O.performance} />
            <Row option={O.cache} hint={errors.cache ? <span role="alert">{t('car.cacheError')}</span> : t('car.cacheHint')}>
                <Value>{cacheInfo ? t('car.cacheUsage', { used: formatByteSize(cacheInfo.bytes), limit: formatByteSize(cacheInfo.limitBytes) }) : t('car.unavailable')}</Value>
                <Button disabled={clearing || !cacheInfo} onClick={() => void confirmClearCache()}>
                    {t(clearing ? 'options.cacheClearing' : 'car.clearCache')}
                </Button>
            </Row>
            <Row option={O.diagnostics} hint={errors.device ? <span role="alert">{t('car.deviceError')}</span> : t('car.diagnosticsHint')} below={deviceInfo ? (
                <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-[var(--st-fill)] p-3 text-xs leading-5 text-[color:var(--st-t2)]">{diagnostics}</pre>
            ) : undefined}>
                {!deviceInfo && <Value>{t('car.unavailable')}</Value>}
                <CopyButton text={diagnostics} disabled={!deviceInfo}>{t('car.copyDiagnostics')}</CopyButton>
            </Row>
            {dialog}
        </Group>
    );
};

export default CarSettingsGroup;
