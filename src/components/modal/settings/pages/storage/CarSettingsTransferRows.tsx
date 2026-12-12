import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FoliaCar } from '../../../../../android/nativeBridge';
import { SheetButton } from '../../../../shared/Sheet';
import ThemedDialog from '../../../../shared/ThemedDialog';
import { Button, Row, Status, Toggle, useSettingsKitTheme } from '../../kit';
import { applyCarSettingsBackup, buildCarSettingsBackup, MAX_BACKUP_BYTES, planCarSettingsBackup } from './carSettingsBackup';
import type { CarBackupGroup, CarBackupPlan } from './carSettingsBackup';
import { O } from './options';

// 文件备份和分组重置共用一次确认，旧版外观短码继续由 ConfigTransferRows 处理。
const groupLabels: Record<CarBackupGroup, string> = {
    appearance: 'options.settingsPageAppearance', styles: 'options.carBackupStyles', player: 'options.settingsPagePlayer',
    home: 'options.settingsPageHome', lyrics: 'options.settingsPageLyrics', playback: 'options.settingsPagePlayback',
    interaction: 'options.settingsPageInteraction', graphics: 'options.settingsPageGraphics',
    storage: 'options.mediaCache', general: 'options.settingsPageGeneral',
};

/** 在系统文件选择器中保存及选取车机设置。只有按下确认按钮才写入偏好。 */
const CarSettingsTransferRows: React.FC = () => {
    const { t } = useTranslation();
    const { isDaylight } = useSettingsKitTheme();
    const fileInput = useRef<HTMLInputElement>(null);
    const [busy, setBusy] = useState(false);
    const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
    const [plan, setPlan] = useState<CarBackupPlan | null>(null);
    const [selected, setSelected] = useState<CarBackupGroup[]>([]);

    const save = async () => {
        setBusy(true);
        setStatus(null);
        try {
            const json = buildCarSettingsBackup();
            const { saved } = await FoliaCar.saveJsonDocument({ name: 'folia-car-settings.json', json });
            if (saved) {
                console.info('[CarSettings] 已保存设置备份', { length: json.length });
                setStatus({ ok: true, text: t('options.carBackupSaved') });
            }
        } catch (error) {
            console.warn('[CarSettings] 保存设置备份失败', error);
            setStatus({ ok: false, text: t('options.carBackupSaveFailed') });
        } finally {
            setBusy(false);
        }
    };

    const preview = (text: string | null) => {
        setStatus(null);
        try {
            const next = planCarSettingsBackup(text);
            setSelected(next.reset ? [] : next.groups.map(group => group.id));
            setPlan(next);
            console.info('[CarSettings] 已检查设置变更', { reset: next.reset, groups: next.groups.length, skipped: next.skipped });
        } catch (error) {
            console.warn('[CarSettings] 无法预览设置', error);
            setStatus({ ok: false, text: t('options.importFailed') });
        }
    };

    // Chrome 74 没有 Blob.text()。读取前检查体积，避免把大文件载入老车机 WebView。
    const readFile = (file: File) => {
        if (file.size > MAX_BACKUP_BYTES) {
            setStatus({ ok: false, text: t('options.carBackupTooLarge') });
            return;
        }
        const reader = new FileReader();
        setBusy(true);
        reader.onload = () => preview(String(reader.result));
        reader.onerror = () => {
            console.warn('[CarSettings] 无法读取设置文件', reader.error);
            setStatus({ ok: false, text: t('options.importFailed') });
        };
        reader.onloadend = () => setBusy(false);
        reader.readAsText(file);
    };

    const apply = () => {
        if (!plan || !selected.length || busy) return;
        setBusy(true);
        try {
            if (applyCarSettingsBackup(plan, selected)) window.location.reload();
        } catch (error) {
            console.warn('[CarSettings] 应用设置失败', error);
            setStatus({ ok: false, text: t('options.carBackupApplyFailed') });
            setBusy(false);
        }
        setPlan(null);
    };

    return (
        <>
            <Row option={O.exportSettings}>
                <Button disabled={busy} onClick={() => void save()}>{t('options.carBackupSave')}</Button>
            </Row>
            <Row option={O.importSettings}>
                <input hidden type="file" ref={fileInput} accept=".json,application/json" onChange={event => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = '';
                    if (file) readFile(file);
                }} />
                <Button disabled={busy} onClick={() => fileInput.current?.click()}>{t('options.carBackupChoose')}</Button>
            </Row>
            <Row option={O.resetSettings}>
                <Button disabled={busy} onClick={() => preview(null)}>{t('options.carBackupChooseGroups')}</Button>
            </Row>
            {status && <Row label={<Status tone={status.ok ? 'ok' : 'error'}>{status.text}</Status>} />}
            <ThemedDialog isOpen={Boolean(plan)} isDaylight={isDaylight} size="m" onClose={() => setPlan(null)}
                title={t(plan?.reset ? 'options.carResetSettings' : 'options.importConfirmTitle')}
                description={plan?.groups.length ? t(plan.reset ? 'options.carBackupResetHint' : 'options.carBackupImportHint') : undefined}
                footer={(
                    <>
                        <SheetButton data-autofocus onClick={() => setPlan(null)}>{t('status.cancel')}</SheetButton>
                        <SheetButton variant="danger" disabled={busy || !selected.length} onClick={apply}>
                            {t('options.carBackupApply')}
                        </SheetButton>
                    </>
                )}
            >
                {plan && !plan.groups.length && <Row label={t('options.carBackupUnchanged')} />}
                {plan && plan.skipped > 0 && <Row notice={t('options.carBackupSkipped', { n: plan.skipped })} />}
                {plan?.groups.map(({ id, changes }) => (
                    <Row key={id} label={t(groupLabels[id])} hint={t('options.importChangeCount', { count: changes.length })}>
                        <Toggle checked={selected.includes(id)} onChange={enabled => {
                            setSelected(current => enabled ? [...current, id] : current.filter(item => item !== id));
                        }} />
                    </Row>
                ))}
            </ThemedDialog>
        </>
    );
};

export default CarSettingsTransferRows;
