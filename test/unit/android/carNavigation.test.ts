// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CarNavigation from '@/android/CarNavigation';
import { useSettingsModalStore } from '@/stores/useSettingsModalStore';

// 主入口应始终可达，按钮只触发对应动作，不依赖悬停或播放器状态。
vi.mock('react-i18next', async importOriginal => ({ ...await importOriginal<typeof import('react-i18next')>(), useTranslation: () => ({ t: (key: string) => key }) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => useSettingsModalStore.getState().closeSettings());

describe('车机固定导航', () => {
    it.each(['player', 'favorites', 'search', 'local'])('从完整设置页点击%s先关闭设置再执行原导航', async target => {
        useSettingsModalStore.getState().openSettings('options', 'car');
        const container = document.createElement('div');
        const root = createRoot(container);
        const navigate = vi.fn(() => useSettingsModalStore.getState().settingsModalState.isOpen);
        try {
            await act(async () => root.render(React.createElement(CarNavigation, { active: 'settings', onOpenPlayer: navigate,
                onOpenFavorites: navigate, onOpenSearch: navigate, onOpenLocal: navigate, onOpenSettings: vi.fn() })));
            await act(async () => container.querySelector<HTMLButtonElement>(`[data-car-action="${target}"]`)!.click());
            expect(useSettingsModalStore.getState().settingsModalState.isOpen).toBe(false);
            expect(navigate).toHaveBeenCalledOnce();
            expect(navigate).toHaveReturnedWith(false);
        } finally { await act(async () => root.unmount()); }
    });

    it('账号入口不退出设置，设置主入口保留打开的会话并执行原动作', async () => {
        useSettingsModalStore.getState().openSettings('options', 'home');
        const container = document.createElement('div');
        const root = createRoot(container);
        const openAccount = vi.fn();
        const openSettings = vi.fn(() => {
            expect(useSettingsModalStore.getState().settingsModalState.isOpen).toBe(true);
            useSettingsModalStore.getState().openSettings('options', 'car');
        });
        try {
            await act(async () => root.render(React.createElement(CarNavigation, { active: 'settings', onOpenPlayer: vi.fn(),
                onOpenFavorites: vi.fn(), onOpenSearch: vi.fn(), onOpenLocal: vi.fn(), onOpenSettings: openSettings,
                provider: { providerId: 'netease', displayName: '网易云音乐', shortName: '网易云', availability: { configured: true },
                    status: 'anonymous', user: null, collections: [] }, onOpenAccount: openAccount })));
            const accountButton = container.querySelector<HTMLButtonElement>('[data-car-account]')!;
            await act(async () => accountButton.click());
            expect(openAccount).toHaveBeenCalledWith(accountButton);
            expect(useSettingsModalStore.getState().settingsModalState.isOpen).toBe(true);
            expect(openSettings).not.toHaveBeenCalled();
            await act(async () => container.querySelector<HTMLButtonElement>('[data-car-action="settings"]')!.click());
            expect(useSettingsModalStore.getState().settingsModalState).toMatchObject({ isOpen: true, initialSubview: 'car' });
            expect(openSettings).toHaveBeenCalledOnce();
        } finally { await act(async () => root.unmount()); }
    });

    it('提供五个文字入口，每个按钮调用自身动作', async () => {
        const container = document.createElement('div');
        const root = createRoot(container);
        const handlers = { player: vi.fn(), favorites: vi.fn(), search: vi.fn(), local: vi.fn(), settings: vi.fn() };
        const callbacks = { onOpenPlayer: handlers.player, onOpenFavorites: handlers.favorites, onOpenSearch: handlers.search,
            onOpenLocal: handlers.local, onOpenSettings: handlers.settings };
        try {
            await act(async () => root.render(React.createElement(CarNavigation, { active: 'local', ...callbacks })));
            const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>('button[data-car-action]'));
            expect(buttons.map(button => button.dataset.carAction)).toEqual(['player', 'favorites', 'search', 'local', 'settings']);
            expect(buttons.every(button => Boolean(button.textContent?.trim()) && button.type === 'button')).toBe(true);
            expect(container.querySelector('[aria-current="page"]')?.getAttribute('data-car-action')).toBe('local');
            for (const button of buttons) await act(async () => button.click());
            Object.values(handlers).forEach(handler => expect(handler).toHaveBeenCalledOnce());
        } finally {
            await act(async () => root.unmount());
        }
    });
});
