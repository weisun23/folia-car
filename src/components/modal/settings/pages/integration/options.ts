import { option, type SettingsGroupDef } from '../../kit';

// src/components/modal/settings/pages/integration/options.ts
// 音乐服务和同步连接共用的设置项。

export const SERVICES: SettingsGroupDef = { id: 'services', titleKey: 'options.settingsHeadingServices' };

export const O = {
    navidrome: option(SERVICES, 'navidrome', 'navidrome.enable'),
    navidromeUrl: option(SERVICES, 'navidromeServerUrl', 'navidrome.serverUrl'),
    navidromeUsername: option(SERVICES, 'navidromeUsername', 'navidrome.username'),
    navidromePassword: option(SERVICES, 'navidromePassword', 'navidrome.password'),
    sync: option(SERVICES, 'r2Sync', 'options.r2Sync'),
    syncUrl: option(SERVICES, 'r2SyncWorkerUrl', 'options.r2SyncWorkerUrl'),
    syncToken: option(SERVICES, 'r2SyncToken', 'options.r2SyncToken'),

    scrobble: option(SERVICES, 'scrobbleSettings', 'options.neteaseScrobble'),
};
