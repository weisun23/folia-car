// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import type { CommandPaletteContext } from '@/components/command-palette/types';

// test/unit/settings/libraryGridOnlySettings.test.ts
// 精简后只保留网格；旧 Bravais 选择回退时仍应显示实际可用的网格设置。

const echo = (key: string) => key;

afterEach(async () => {
    const { useLibrarySuiteStore } = await import('@/library/core/suite/useLibrarySuiteStore');
    useLibrarySuiteStore.setState({ suite: 'grid' });
});

const useSuite = async (suite: 'grid' | 'bravais') => {
    const { useLibrarySuiteStore } = await import('@/library/core/suite/useLibrarySuiteStore');
    useLibrarySuiteStore.setState({ suite });
};

const searchTargets = async () => {
    const { SETTINGS_PAGE_OPTIONS } = await import('@/components/modal/settings/pages');
    const { buildSettingsNavGroups } = await import('@/components/modal/settings/navigation/settingsNavModel');
    const { buildSettingsSearchEntries } = await import('@/components/modal/settings/navigation/settingsNavSearch');
    return new Set(buildSettingsSearchEntries(
        buildSettingsNavGroups(echo, { isElectron: false }),
        SETTINGS_PAGE_OPTIONS,
        echo,
        { isElectron: false },
    ).map(entry => entry.targetId));
};

const GRID_ONLY_TARGETS = ['grid3dCardStyle', 'rememberHomeCardPosition', 'gridViewCardSettings', 'gridViewFullBleedCover', 'gridSlideTarget'];

describe('settings that only one library UI reads', () => {
    it('保留网格设置搜索，旧界面选择回退后同样可用', async () => {
        await useSuite('grid');
        const underGrid = await searchTargets();
        for (const target of GRID_ONLY_TARGETS) expect(underGrid.has(target), target).toBe(true);
        expect(underGrid.has('stageTrackPillOnHome')).toBe(true);

        await useSuite('bravais');
        const underBravais = await searchTargets();
        for (const target of GRID_ONLY_TARGETS) expect(underBravais.has(target), target).toBe(true);
        expect(underBravais.has('stageTrackPillOnHome')).toBe(true);
        // 首页入口保留；电脑快捷键已移除，不再作为任一界面的设置出现。
        expect(underBravais.has('homeTabsVisibility')).toBe(true);
        expect(underBravais.has('gridPaletteHotkey')).toBe(false);
        // The search module loads the whole command registry the first time.
    }, 30000);

    it('offer their commands only while the grid is the effective suite', async () => {
        const { settingsCommands } = await import('@/components/command-palette/commands/settingsCommands');
        const ids = [
            'settings-grid-card-style',
            'home-card-position-toggle',
            'settings-grid-action-button',
            'settings-gridview-cards',
            'settings-toggle-gridview-full-bleed-cover',
            'settings-toggle-gridview-square-cards',
        ];
        const commands = ids.map(id => settingsCommands.find(command => command.id === id)!);
        expect(commands.every(Boolean)).toBe(true);
        const contextFor = (isGridLibraryActive: boolean) => ({
            settings: { isGridLibraryActive: () => isGridLibraryActive, canUseGridViewSquareCards: () => true },
        }) as unknown as CommandPaletteContext;

        for (const command of commands) {
            expect(command.isAvailable?.(contextFor(true)), command.id).toBe(true);
            expect(command.isAvailable?.(contextFor(false)), command.id).toBe(false);
        }
    }, 30000);
});
