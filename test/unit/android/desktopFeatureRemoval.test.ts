import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { COMMAND_PALETTE_COMMANDS } from '../../../src/components/command-palette/commandRegistry';
import { buildSettingsNavGroups, flattenSettingsNavItems } from '../../../src/components/modal/settings/navigation/settingsNavModel';

// 合并上游时保持车机源码减法：不能只把PC入口隐藏，却重新带回独占模块或IPC。
const root = path.resolve(__dirname, '../../..');
const removed = [
    'electron/globalShortcuts.cjs', 'electron/wallpaper', 'electron/discordPresence.cjs', 'electron/updateChannels.cjs',
    'electron/stageApi.cjs', 'electron/lyricApi.cjs', 'src/components/obs', 'src/components/remote',
    'src/components/command-palette/globalShortcuts', 'src/components/command-palette/customShortcut.ts',
    'src/components/command-palette/executeShortcuts.ts', 'src/components/modal/settings/pages/DesktopPage.tsx',
    'stage-client.html', 'mod-export.html',
];

describe('车机电脑功能源码移除', () => {
    it('独占功能源码实际不存在，基础播放与主题入口仍存在', () => {
        for (const file of removed) expect(existsSync(path.join(root, file)), file).toBe(false);
        for (const file of ['src/android/nativeAudio.ts', 'src/android/playbackBridge.ts', 'src/services/onlineMusic/omni.ts', 'src/components/visualizer/GlowWord.tsx']) {
            expect(existsSync(path.join(root, file)), file).toBe(true);
        }
    });

    it('桌面设置和外部控制命令不再注册', () => {
        expect(flattenSettingsNavItems(buildSettingsNavGroups(key => key, { isElectron: true })).map(item => item.id)).not.toContain('desktop');
        const ids = COMMAND_PALETTE_COMMANDS.map(command => command.id);
        for (const id of ['settings-global-shortcuts', 'settings-custom-shortcut', 'settings-wallpaper-mode', 'settings-stage-mode', 'settings-obs-browser-source', 'desktop-toggle-remote-control']) {
            expect(ids, id).not.toContain(id);
        }
        expect(ids).toContain('playback-next');
        expect(ids).toContain('settings-options');
    });

    it('后端及预加载桥不再提供已删除功能的IPC', () => {
        for (const file of ['electron/main.cjs', 'electron/preload.cjs']) {
            const text = readFileSync(path.join(root, file), 'utf8');
            for (const channel of ["'remote-control-open'", "'stage-set-enabled'", "'obs-browser-source-set-enabled'", "'lyric-api-set-enabled'", "'video-export-open-file'", "'playback-sync-bridge-get-status'"]) {
                expect(text, `${file}: ${channel}`).not.toContain(channel);
            }
        }
    });
});
