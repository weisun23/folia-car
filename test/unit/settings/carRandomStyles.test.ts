// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AppearancePage from '../../../src/components/modal/settings/pages/AppearancePage';
import { useVisualizerSettingsStore } from '../../../src/stores/useVisualizerSettingsStore';
import { pickRandomVisualizerMode } from '../../../src/utils/randomVisualizerModes';

// 设置页真实开关写入既有随机候选池，不创建第二套仅影响外观的选择。
vi.mock('../../../src/android/nativeBridge', () => ({ isAndroidCar: () => true }));
vi.mock('../../../src/i18n/config', () => ({ default: { t: (key: string) => key }, readStoredAppLanguagePreference: () => 'system' }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../../../src/components/modal/settings/pages/settingsPageContext', () => ({ useSettingsPage: () => ({ isElectron: false, themeControls: {}, onOpenVisPlayground: vi.fn() }) }));
vi.mock('../../../src/components/modal/settings/pages/ai/AiProviderSettings', () => ({ default: () => null, AI_SETTINGS_OPTIONS: [] }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.replaceChildren(); localStorage.clear(); });

describe('车机外观页随机样式管理', () => {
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
