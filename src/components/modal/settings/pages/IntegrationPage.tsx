import React from 'react';
import { useTranslation } from 'react-i18next';
import { usePlaybackReportReady } from '../../../../services/onlineMusic/playbackReportGate';
import { useAudioSettingsStore } from '../../../../stores/useAudioSettingsStore';
import { Group, Row, Toggle, type SettingsOptionDef } from '../kit';
import NavidromeRows from './integration/NavidromeRows';
import { O, SERVICES } from './integration/options';
import SyncServerRows from './integration/SyncServerRows';

// 连接与集成保留音乐服务、同步服务和听歌报告设置。
export const OPTIONS: SettingsOptionDef[] = Object.values(O);

const IntegrationPage: React.FC = () => {
    const { t } = useTranslation();
    const scrobbleEnabled = useAudioSettingsStore(state => state.neteaseScrobbleEnabled);
    const setScrobbleEnabled = useAudioSettingsStore(state => state.handleToggleNeteaseScrobble);
    const canScrobble = usePlaybackReportReady();

    return (
        <Group def={SERVICES}>
            <NavidromeRows />
            <SyncServerRows />
            <Row option={O.scrobble} hint={t(canScrobble ? 'options.neteaseScrobbleDesc' : 'options.neteaseScrobbleSignInHint')} disabled={!canScrobble}>
                <Toggle checked={scrobbleEnabled} onChange={setScrobbleEnabled} />
            </Row>
        </Group>
    );
};

export default IntegrationPage;
