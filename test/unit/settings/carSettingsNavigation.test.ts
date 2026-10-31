import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildSettingsNavGroups, flattenSettingsNavItems } from '../../../src/components/modal/settings/navigation/settingsNavModel';
import { sectionForSettingsSubview } from '../../../src/components/modal/settings/navigation/settingsLastSection';
import { LEGACY_SETTINGS_ENTRY_ANCHORS, settingsAnchorSubview } from '../../../src/components/modal/settings/navigation/settingsAnchorModel';

// 车机设置压缩分类后，旧命令与链接必须仍然落到可见页。
describe('car settings navigation', () => {
    it('shows the five common categories', () => {
        expect(flattenSettingsNavItems(buildSettingsNavGroups(key => key, { isElectron: false })).map(item => item.id))
            .toEqual(['account', 'playback', 'display', 'storage', 'car']);
    });

    it.each([
        ['appearance', 'display'], ['player', 'display'], ['home', 'display'], ['interaction', 'display'],
        ['graphics', 'display'], ['lyrics', 'playback'], ['integration', 'account'], ['general', 'car'],
        ['desktop', 'car'], ['mods', 'car'], ['lyricFilter', 'playback'], ['globalLyricOffset', 'playback'],
    ] as const)('lands legacy %s on %s', (legacy, expected) => {
        expect(sectionForSettingsSubview(legacy)).toBe(expected);
    });

    it('physically removes exclusive tutorial, community, export and mod settings modules', () => {
        const paths = ['src/components/ponder', 'src/services/ponder', 'src/utils/ponder', 'src/types/ponder.ts',
            path.join('src/stores', 'usePonderStore.ts'), 'src/hooks/usePonderSessionKeys.ts', 'src/components/modal/UserGuideModal.tsx',
            'src/services/lyricExport', 'src/components/shared/discordCommunity.ts', 'src/components/shared/qqCommunity.ts',
            'src/components/modal/settings/pages/ModsPage.tsx'];
        expect(paths.filter(path => existsSync(path))).toEqual([]);
        const commands = readFileSync('src/components/command-palette/commands/settingsCommands.ts', 'utf8');
        expect(commands).not.toMatch(/ponder-current-page|lyricExportCommands|settings-ponder-hints|ponder-touch-button-toggle/);
    });

    it('gives legacy page commands a real anchor on the destination page', () => {
        for (const [subview, anchor] of Object.entries(LEGACY_SETTINGS_ENTRY_ANCHORS)) {
            expect(settingsAnchorSubview(anchor!)).toBe(sectionForSettingsSubview(subview as keyof typeof LEGACY_SETTINGS_ENTRY_ANCHORS));
        }
    });
});
