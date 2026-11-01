// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import GeneralPage from '../../../src/components/modal/settings/pages/GeneralPage';
import DeveloperPage, { OPTIONS } from '../../../src/components/modal/settings/pages/DeveloperPage';
import { isDrawnHere } from '../../../src/components/modal/settings/kit/options';

// 验证车机不会挂载桌面专属控件或订阅桌面诊断，同时保留普通 Web 与 Electron。
const platform = vi.hoisted(() => ({ android: true, electron: false }));
const debug = vi.hoisted(() => ({ subscribe: vi.fn(() => () => {}), snapshot: {
    available: false, runtimeLogEnabled: false, runtimeLogMode: 'append', memoryMonitorEnabled: false,
    memoryLogEnabled: false, memoryLogMode: 'append', memoryIntervalMs: 2000,
    runtimeFile: null, memoryFile: null, logsRoot: null,
} }));
vi.mock('../../../src/android/nativeBridge', () => ({ isAndroidCar: () => platform.android }));
vi.mock('react-i18next', async importOriginal => ({ ...await importOriginal<typeof import('react-i18next')>(),
    useTranslation: () => ({ t: (key: string) => key, i18n: { resolvedLanguage: 'zh-CN' } }),
}));
vi.mock('../../../src/components/modal/settings/pages/settingsPageContext', () => ({ useSettingsPage: () => ({
    isElectron: platform.electron, viewProps: { desktop: { preferences: { openPlayerOnLaunch: false, onToggleOpenPlayerOnLaunch: vi.fn() } } },
}) }));
vi.mock('../../../src/android/CarSettingsGroup', () => ({ default: () => React.createElement('div', { 'data-car-diagnostics': true }), CAR_OPTIONS: [] }));
vi.mock('../../../src/services/debug/debugModule', () => ({
    subscribeToDebugModule: debug.subscribe, getDebugModuleSnapshot: () => debug.snapshot,
    openDebugLogsFolder: vi.fn(), setDebugModuleState: vi.fn(),
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
const render = (component: React.FC) => {
    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    act(() => root!.render(React.createElement(component)));
    return host;
};
afterEach(() => {
    act(() => root?.unmount());
    root = undefined;
    document.body.replaceChildren();
    platform.android = true;
    platform.electron = false;
    debug.subscribe.mockClear();
});

describe('车机桌面设置清理', () => {
    it('车机保留语言与原生诊断，移除桌面启动和标题栏分组', () => {
        const host = render(GeneralPage);
        expect(host.querySelector('[data-settings-row="appLanguage"]')).not.toBeNull();
        expect(host.querySelector('[data-car-diagnostics]')).not.toBeNull();
        expect(host.querySelector('[data-settings-row="alwaysShowMainWindowTitlebar"]')).toBeNull();
        expect(host.querySelector('[data-settings-anchor="labWindowAndTools"]')).toBeNull();
    });

    it('车机会话日志保留，桌面文件与内存控件不挂载也不订阅', () => {
        const host = render(DeveloperPage);
        expect(host.querySelector('[data-settings-row="consoleLogCapture"]')).not.toBeNull();
        expect(host.querySelector('[data-settings-row="debugLogsToFile"]')).toBeNull();
        expect(host.querySelector('[data-settings-row="memoryMonitor"]')).toBeNull();
        expect(debug.subscribe).not.toHaveBeenCalled();
        expect(OPTIONS.filter(option => isDrawnHere(option, { isElectron: false })).map(option => option.id)).toEqual(['consoleLogCapture']);
    });

    it.each([false, true])('非原生界面保留原有桌面专属设置（Electron=%s）', electron => {
        platform.android = false;
        platform.electron = electron;
        const host = render(DeveloperPage);
        expect(host.querySelector('[data-settings-row="memoryMonitor"]')).not.toBeNull();
        expect(debug.subscribe).toHaveBeenCalled();
    });
});
