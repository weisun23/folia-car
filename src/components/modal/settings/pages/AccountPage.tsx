import React, { useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { RefreshCw } from 'lucide-react';
import { isAndroidCar } from '../../../../android/nativeBridge';
import { clearProviderCache, getProviderCacheUsage, type ProviderCacheUsage } from '../../../../android/providerCache';
import { omni } from '../../../../services/onlineMusic/omni';
import { useOnlineProviderAccountStore } from '../../../../stores/useOnlineProviderAccountStore';
import { usePlaybackStore } from '../../../../stores/usePlaybackStore';
import { useCarSettingsStore } from '../../../../stores/useCarSettingsStore';
import { getOnlineProviderIdForSong } from '../../../../utils/appPlaybackGuards';
import { formatByteSize } from '../../../../utils/formatByteSize';
import { useConfirmDialog } from '../../../shared/useConfirmDialog';
import { useSettingsPage } from './settingsPageContext';
import { openLoginWindow } from '../../../login/loginWindowStore';
import { closeSettings } from '../../../../stores/useSettingsModalStore';
import { Button, Group, Row, Toggle, option, useSettingsKitTheme, type SettingsGroupDef, type SettingsOptionDef } from '../kit';
import IntegrationPage, { OPTIONS as INTEGRATION_OPTIONS } from './IntegrationPage';

// 账号页直接复用平台登录窗口和现有服务设置，不另建账户数据流。
const ACCOUNT: SettingsGroupDef = { id: 'onlineAccounts', titleKey: 'options.settingsPageAccount' };
const login = option(ACCOUNT, 'onlineAccountLogin', 'options.settingsAccountAccess');
const SOURCES: SettingsGroupDef = { id: 'androidSources', titleKey: 'car.sourcesTitle', available: isAndroidCar };
const usageOption = option(SOURCES, 'providerStorage', 'car.sourcesUsage');
export const OPTIONS: SettingsOptionDef[] = [login, usageOption, ...INTEGRATION_OPTIONS];

/** 只在用户主动查看占用时扫描缓存，停用平台时不清除已有资料。 */
function ProviderSettings() {
    const { t } = useTranslation();
    const { isDaylight } = useSettingsKitTheme();
    const { ask, dialog } = useConfirmDialog(isDaylight);
    const { storage } = useSettingsPage().viewProps;
    const active = useOnlineProviderAccountStore(state => state.activeProviderId);
    const accounts = useOnlineProviderAccountStore(state => state.accounts);
    const playing = usePlaybackStore(state => state.currentSong && getOnlineProviderIdForSong(state.currentSong));
    const [usage, setUsage] = useState<Record<string, ProviderCacheUsage>>();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(false);
    useSyncExternalStore(omni.subscribeProviders, omni.getProviderRegistryVersion);

    const updateCache = async (source?: { providerId: string; displayName: string }) => {
        if (busy || storage.isCleaning) return;
        setBusy(true);
        try {
            if (source && !await ask({ title: t('car.sourceClear', { name: source.displayName }), description: t('car.sourceConfirm'),
                confirmText: t('ui.clear'), confirmVariant: 'danger' })) return;
            setError(false);
            if (source) {
                await clearProviderCache(source.providerId);
                await Promise.all([useCarSettingsStore.getState().refreshInfo(), storage.onRefreshUsage()]);
            }
            setUsage(await getProviderCacheUsage());
        } catch (reason) {
            setUsage(undefined);
            setError(true);
            console.warn('[MusicSources] 平台缓存操作未完成', { providerId: source?.providerId }, reason);
        } finally {
            setBusy(false);
        }
    };

    const toggle = (providerId: string, enabled: boolean) => {
        try {
            if (!omni.setProviderEnabled(providerId, enabled)) return;
            setError(false);
            if (enabled) void omni.readAccount(providerId, 'start').catch(reason => {
                console.warn('[MusicSources] 启用后读取账号失败', { providerId }, reason);
            });
        } catch (reason) {
            setError(true);
            console.warn('[MusicSources] 无法保存平台开关', { providerId }, reason);
        }
    };

    return <Group def={SOURCES} foot={t('car.sourcesHint')}>
        <Row option={usageOption} hint={t('car.sourcesUsageHint')}>
            <Button variant="quiet" icon={RefreshCw} disabled={busy || Boolean(storage.isCleaning)} onClick={() => void updateCache()}>
                {t(busy ? 'home.loading' : usage ? 'car.refresh' : 'car.sourceMeasure')}
            </Button>
        </Row>
        {error && <Row notice={<span role="alert">{t('car.sourcesError')}</span>} />}
        {omni.getProviderSettings().map(source => {
            const { providerId, enabled, displayName } = source;
            const locked = providerId === active || providerId === playing;
            const account = accounts[providerId];
            const role = providerId === active ? t('car.sourceActive') : providerId === playing ? t('car.sourcePlaying') : '';
            const status = !enabled ? t('car.sourceOff') : account?.user ? t('login.rowSignedIn') : t('login.rowSignedOut');
            const bytes = usage?.[providerId];
            const total = bytes && bytes.media + bytes.lyrics + bytes.cover;
            const hint = bytes ? t('car.sourceSizes', { media: formatByteSize(bytes.media), cover: formatByteSize(bytes.cover),
                lyrics: formatByteSize(bytes.lyrics) }) : undefined;
            return <Row key={providerId} label={displayName} hint={[role, status, hint].filter(Boolean).join(' · ')}>
                {total !== undefined && total > 0 && (
                    <Button disabled={busy || Boolean(storage.isCleaning)} onClick={() => void updateCache(source)}>
                        {t('ui.clear')} {formatByteSize(total)}
                    </Button>
                )}
                <Toggle checked={enabled} disabled={locked} onChange={value => toggle(providerId, value)} />
            </Row>;
        })}
        {dialog}
    </Group>;
}

/** 打开现有平台选择与登录窗口，让账号操作保持一步可达。 */
const AccountPage: React.FC = () => {
    const { t } = useTranslation();
    return <>
        <Group def={ACCOUNT} bare>
            <Row option={login} hint={t('options.settingsAccountAccessDesc')} onClick={() => {
                closeSettings();
                openLoginWindow();
            }} />
        </Group>
        {isAndroidCar() && <ProviderSettings />}
        <IntegrationPage />
    </>;
};

export default AccountPage;
