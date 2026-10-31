import React from 'react';
import { useTranslation } from 'react-i18next';
import { openLoginWindow } from '../../../login/loginWindowStore';
import { closeSettings } from '../../../../stores/useSettingsModalStore';
import { Group, Row, option, type SettingsGroupDef, type SettingsOptionDef } from '../kit';
import IntegrationPage, { OPTIONS as INTEGRATION_OPTIONS } from './IntegrationPage';

// 账号页直接复用平台登录窗口和现有服务设置，不另建账户数据流。
const ACCOUNT: SettingsGroupDef = { id: 'onlineAccounts', titleKey: 'options.settingsPageAccount' };
const login = option(ACCOUNT, 'onlineAccountLogin', 'options.settingsAccountAccess');
export const OPTIONS: SettingsOptionDef[] = [login, ...INTEGRATION_OPTIONS];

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
        <IntegrationPage />
    </>;
};

export default AccountPage;
