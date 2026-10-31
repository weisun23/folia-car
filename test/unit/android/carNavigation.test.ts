// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import CarNavigation from '@/android/CarNavigation';

// 主入口应始终可达，按钮只触发对应动作，不依赖悬停或播放器状态。
vi.mock('react-i18next', async importOriginal => ({ ...await importOriginal<typeof import('react-i18next')>(), useTranslation: () => ({ t: (key: string) => key }) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('车机固定导航', () => {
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
