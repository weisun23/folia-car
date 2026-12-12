// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import CommandPalette from '@/components/command-palette/CommandPalette';
import { useCommandPalette } from '@/components/command-palette/useCommandPalette';
import type { CommandPaletteContext } from '@/components/command-palette/types';
import { buildVisualizerCommandContext } from '@/components/app/command-palette-context/buildVisualizerCommandContext';
import { useInteractionSettingsStore } from '@/stores/useInteractionSettingsStore';
import { useVisualizerSettingsStore } from '@/stores/useVisualizerSettingsStore';
import { DEFAULT_THEME } from '@/services/baseThemes';

// 只注册两个选择器，保留命令执行、样式落盘、切换后关闭和键盘返回的实际逻辑。
vi.mock('@/components/command-palette/commandRegistry', async importOriginal => {
    const registry = await importOriginal<typeof import('@/components/command-palette/commandRegistry')>();
    const commands = registry.COMMAND_PALETTE_COMMANDS.filter(item => ['visualizer-picker', 'background-picker'].includes(item.id));
    return { ...registry, COMMAND_PALETTE_COMMANDS: commands };
});
vi.mock('@/android/nativeBridge', async importOriginal => ({ ...await importOriginal<object>(), isAndroidCar: () => true }));
vi.mock('@/services/aiText', () => ({ isLyricSegmentationAiAvailable: () => false }));
vi.mock('react-i18next', async importOriginal => ({
    ...await importOriginal<object>(), useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'zh-CN' } }),
}));

it('车机可以连续试用歌词样式，退出后记住偏好，取消勾选或切换背景仍按原规则关闭', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const scroll = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = vi.fn();
    const host = document.createElement('div');
    const root = createRoot(host);
    let palette!: ReturnType<typeof useCommandPalette>;
    function Probe() {
        useInteractionSettingsStore(state => state.visualizerPickerKeepOpen);
        useVisualizerSettingsStore(state => state.visualizerMode);
        const context = {
            scope: {}, shared: { t: (key: string, fallback?: string) => fallback ?? key },
            visualizer: buildVisualizerCommandContext({ save: vi.fn(), reset: vi.fn() }),
        } as CommandPaletteContext;
        palette = useCommandPalette({ isBlocked: false, context });
        return React.createElement(CommandPalette, {
            ...palette, context, isDaylight: false, theme: DEFAULT_THEME,
            onActiveCommandChange: palette.setActiveCommand, onActiveIndexChange: palette.setActiveIndex,
            onClose: palette.close, onCompositionStart: vi.fn(), onCompositionEnd: vi.fn(),
            onExecuteActive: palette.executeActive, onExecuteMatch: palette.executeMatch,
            onExecutePinnedCommand: palette.executePinnedCommand, onQueryChange: palette.setQuery, onQueryCommit: palette.commitQuery,
        });
    }
    const open = async (id = 'visualizer-picker') => {
        await act(async () => palette.invokeCommandById(id));
        // 面板由 React.lazy 在第一次提交后加载，等真实导入完成再触发操作。
        await act(async () => vi.dynamicImportSettled());
        expect(palette.activeCommand?.id).toBe(id);
    };
    const click = (selector: string) => act(async () => host.querySelector<HTMLElement>(selector)!.click());
    const checkbox = 'input[type="checkbox"]';
    try {
        await act(async () => root.render(React.createElement(Probe)));
        await open();
        expect(host.querySelector<HTMLInputElement>(checkbox)?.checked).toBe(false);
        expect(host.querySelector('.backdrop-blur-md')).toBeNull();
        await click(checkbox);
        expect(localStorage.getItem('visualizer_picker_keep_open')).toBe('true');
        useVisualizerSettingsStore.setState({ randomVisualizerModePerSong: true });
        await act(async () => palette.commitQuery('a'));
        await click('[data-picker-mode="partita"]');
        expect(palette.isOpen).toBe(true);
        expect(palette.query).toBe('a');
        expect(useVisualizerSettingsStore.getState()).toMatchObject({ visualizerMode: 'partita', randomVisualizerModePerSong: false });
        await click('[data-picker-mode="classic"]');
        expect(localStorage.getItem('visualizer_mode')).toBe('classic');
        await act(async () => palette.commitQuery('partita'));
        await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); });
        expect(localStorage.getItem('visualizer_mode')).toBe('partita');
        expect(palette.isOpen).toBe(true);
        await click('[aria-label="commandPalette.close"]');
        expect(palette.isOpen).toBe(false);
        await open();
        expect(host.querySelector<HTMLInputElement>(checkbox)?.checked).toBe(true);
        await click('[aria-label="ui.clearActiveCommand"]');
        expect(palette.activeCommand).toBeNull();
        expect(palette.isOpen).toBe(true);
        await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
        expect(palette.isOpen).toBe(false);
        await open('background-picker');
        expect(host.querySelector(checkbox)).toBeNull();
        await click('[data-picker-mode="common"]');
        expect(palette.isOpen).toBe(false);
        await open();
        await click(checkbox);
        await click('[data-picker-mode="partita"]');
        expect(palette.isOpen).toBe(false);
    } finally {
        await act(async () => root.unmount());
        HTMLElement.prototype.scrollIntoView = scroll;
        vi.unstubAllGlobals();
    }
});
