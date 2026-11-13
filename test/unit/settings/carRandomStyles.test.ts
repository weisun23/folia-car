// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AppearancePage from '../../../src/components/modal/settings/pages/AppearancePage';
import { useVisualizerSettingsStore } from '../../../src/stores/useVisualizerSettingsStore';
import { pickRandomVisualizerMode } from '../../../src/utils/randomVisualizerModes';
import { useStatusMessageStore } from '../../../src/stores/useStatusMessageStore';
import { getVisualizerRegistryEntry } from '../../../src/components/visualizer/registry';
import { BUILTIN_VISUALIZER_MODES } from '../../../src/types/visualizerModes';

// 设置页真实开关写入既有随机候选池，不创建第二套仅影响外观的选择。
vi.mock('../../../src/android/nativeBridge', () => ({ isAndroidCar: () => true }));
vi.mock('../../../src/i18n/config', () => ({ default: { t: (key: string) => key }, readStoredAppLanguagePreference: () => 'system' }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, values?: { selected: number; total: number }) => values ? `${key} ${values.selected}/${values.total}` : key }) }));
vi.mock('../../../src/components/modal/settings/pages/settingsPageContext', () => ({ useSettingsPage: () => ({ isElectron: false, themeControls: {}, onOpenVisPlayground: vi.fn() }) }));
vi.mock('../../../src/components/modal/settings/pages/ai/AiProviderSettings', () => ({ default: () => null, AI_SETTINGS_OPTIONS: [] }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.replaceChildren(); localStorage.clear(); });

describe('车机外观页随机样式管理', () => {
    it('每档总开关识别部分选中，可整组关闭及全选，保留其他档位并持久化', async () => {
        for (const tier of ['light', 'balanced', 'heavy']) {
            const entries = BUILTIN_VISUALIZER_MODES.filter(mode => getVisualizerRegistryEntry(mode).performanceTier === tier);
            const outside = tier === 'light' ? 'monet' : 'still';
            useVisualizerSettingsStore.setState({ randomVisualizerModePerSong: false, visualizerMode: 'nebbia', randomVisualizerModes: [entries[0], outside] });
            const host = document.body.appendChild(document.createElement('div'));
            const root = createRoot(host);
            try {
                act(() => root.render(React.createElement(AppearancePage)));
                const group = host.querySelector(`[data-visualizer-cost="${tier}"]`)!;
                const toggle = group.querySelector<HTMLButtonElement>('[role="switch"]');
                expect(toggle).not.toBeNull();
                expect(toggle!.getAttribute('aria-checked')).toBe('true');
                expect(host.querySelector(`[id="${toggle!.getAttribute('aria-labelledby')}"]`)?.textContent).toBe(`options.visualizerCost_${tier}`);
                expect(group.textContent).toContain(`options.randomPoolCount 1/${entries.length}`);
                act(() => toggle!.click());
                expect(useVisualizerSettingsStore.getState().randomVisualizerModes).toEqual([outside]);
                expect(toggle!.getAttribute('aria-checked')).toBe('false');
                act(() => toggle!.click());
                expect([...useVisualizerSettingsStore.getState().randomVisualizerModes].sort()).toEqual([...entries, outside].sort());
                expect(group.textContent).toContain(`options.randomPoolCount ${entries.length}/${entries.length}`);
                expect(useVisualizerSettingsStore.getState()).toMatchObject({ randomVisualizerModePerSong: false, visualizerMode: 'nebbia' });
            } finally { act(() => root.unmount()); }
        }
        const savedModes = useVisualizerSettingsStore.getState().randomVisualizerModes;
        vi.resetModules();
        const { useVisualizerSettingsStore: restoredStore } = await import('../../../src/stores/useVisualizerSettingsStore');
        expect(restoredStore.getState().randomVisualizerModes).toEqual(savedModes);
    });
    it('最后一组选中候选不能整组关闭，保留状态并显示既有提示', () => {
        useVisualizerSettingsStore.setState({ randomVisualizerModes: ['classic', 'still'] });
        useStatusMessageStore.setState({ message: null });
        const host = document.body.appendChild(document.createElement('div'));
        const root = createRoot(host);
        try {
            act(() => root.render(React.createElement(AppearancePage)));
            const toggle = host.querySelector<HTMLButtonElement>('[data-visualizer-cost="light"] [role="switch"]');
            expect(toggle).not.toBeNull();
            act(() => toggle!.click());
            expect(useVisualizerSettingsStore.getState().randomVisualizerModes).toEqual(['classic', 'still']);
            expect(toggle!.getAttribute('aria-checked')).toBe('true');
            expect(useStatusMessageStore.getState().message).toEqual({ type: 'info', text: 'options.randomVisualizerAtLeastOne' });
        } finally { act(() => root.unmount()); }
    });
    it('分档显示后修改一个档位不丢失其他档位候选，最后一个仍不可关闭', () => {
        useVisualizerSettingsStore.setState({ randomVisualizerModePerSong: true, randomVisualizerModes: ['still', 'monet', 'machi'] });
        const host = document.body.appendChild(document.createElement('div'));
        const root = createRoot(host);
        try {
            act(() => root.render(React.createElement(AppearancePage)));
            expect(host.querySelectorAll('[data-visualizer-cost]')).toHaveLength(3);
            const click = (mode: string) => act(() => host.querySelector<HTMLButtonElement>(`[role="checkbox"][data-value="${mode}"]`)!.click());
            click('machi');
            expect([...useVisualizerSettingsStore.getState().randomVisualizerModes].sort()).toEqual(['monet', 'still']);
            click('still');
            click('monet');
            expect(useVisualizerSettingsStore.getState().randomVisualizerModes).toEqual(['monet']);
            click('claddagh');
            expect([...useVisualizerSettingsStore.getState().randomVisualizerModes].sort()).toEqual(['claddagh', 'monet']);
        } finally { act(() => root.unmount()); }
    });
    it('未开启随机也能禁用样式，切歌只从启用样式选择并至少保留一种', () => {
        useVisualizerSettingsStore.setState({ randomVisualizerModePerSong: false, randomVisualizerModes: ['classic', 'machi'] });
        const host = document.body.appendChild(document.createElement('div'));
        const root = createRoot(host);
        try {
            act(() => root.render(React.createElement(AppearancePage)));
            const machi = host.querySelector<HTMLButtonElement>('[role="checkbox"][data-value="machi"]');
            expect(machi).not.toBeNull();
            act(() => machi!.click());
            const modes = useVisualizerSettingsStore.getState().randomVisualizerModes;
            expect(modes).toEqual(['classic']);
            expect(pickRandomVisualizerMode(modes, 'machi', () => 0.99)).toBe('classic');
            act(() => host.querySelector<HTMLButtonElement>('[role="checkbox"][data-value="classic"]')!.click());
            expect(useVisualizerSettingsStore.getState().randomVisualizerModes).toEqual(['classic']);
        } finally { act(() => root.unmount()); }
    });
});
