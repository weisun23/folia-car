// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AndroidCoverGrid } from '../../../src/library/suites/grid/shared/AndroidCoverGrid';

// 用真实 react-window 的尺寸回调验证短视口布局，封面下载由已有缓存 hook 的边界替身隔离。
vi.mock('../../../src/hooks/useAndroidCachedCover', () => ({ useAndroidCachedCover: (url: string) => url }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, fallback?: string) => fallback ?? key }) }));
const observers = new Map<Element, ResizeObserverCallback>();
let root: Root | undefined;
beforeAll(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class {
        constructor(private callback: ResizeObserverCallback) {}
        observe(target: Element) { observers.set(target, this.callback); }
        unobserve(target: Element) { observers.delete(target); }
        disconnect() {}
    });
});
afterEach(() => {
    act(() => root?.unmount()); root = undefined;
    document.body.textContent = '';
    observers.clear(); vi.restoreAllMocks(); vi.unstubAllGlobals();
});

const resize = (height: number) => act(() => {
    for (const [target, callback] of observers) callback([{ target, contentRect: { width: 1192, height } } as ResizeObserverEntry], {} as ResizeObserver);
});
const items = Array.from({ length: 300 }, (_, index) => ({ id: `track-${index}`, name: `歌曲${index}`, subtitle: `歌手${index}`, coverUrl: `data:image/png,cover${index}` }));

describe('车机封面网格的可用高度', () => {
    it('80px视口内首卡以64px横卡显示，保留曲名、副文、队列动作和有限虚拟行', () => {
        const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
        const onSelect = vi.fn(); const onFocusedIndexChange = vi.fn(); const onAddToQueue = vi.fn();
        act(() => root!.render(React.createElement(AndroidCoverGrid, { items, onSelect, onFocusedIndexChange, onAddToQueue })));
        resize(80);
        const card = host.querySelector<HTMLElement>('[data-car-cover-index="0"]')!;
        const button = card.querySelector('button')!;
        expect(button.style.height).toBe('64px');
        expect(button.querySelector('img')!.parentElement!.style.height).toBe('48px');
        expect(button.textContent).toBe('歌曲0歌手0');
        expect(card.closest<HTMLElement>('[role="listitem"]')!.style.height).toBe('76px');
        expect(host.querySelectorAll('[data-car-cover-card]').length).toBeLessThanOrEqual(18);
        act(() => { button.focus(); button.click(); card.querySelectorAll('button')[1]!.click(); });
        expect(onSelect).toHaveBeenCalledWith(0);
        expect(onFocusedIndexChange).toHaveBeenCalledWith(0);
        expect(onAddToQueue).toHaveBeenCalledWith(0);
    });

    it('同宽恢复正常高度后仍用方封面和下方副文，焦点与移除索引保持不变', () => {
        const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
        const onSelect = vi.fn(); const onRemove = vi.fn();
        act(() => root!.render(React.createElement(AndroidCoverGrid, { items, focusedIndex: 1, onSelect, onRemove })));
        resize(80);
        resize(500);
        const card = host.querySelector<HTMLElement>('[data-car-cover-index="1"]')!;
        const button = card.querySelector('button')!;
        const cover = button.querySelector('img')!.parentElement!;
        expect(button.style.height).toBe('');
        expect(parseFloat(cover.style.height)).toBeCloseTo(184.666667);
        expect(button.textContent).toBe('歌曲1');
        expect(card.textContent).toContain('歌手1');
        expect(button.getAttribute('aria-current')).toBe('true');
        expect(parseFloat(card.closest<HTMLElement>('[role="listitem"]')!.style.height)).toBeCloseTo(262.666667);
        act(() => { button.click(); card.querySelectorAll('button')[1]!.click(); });
        expect(onSelect).toHaveBeenCalledWith(1);
        expect(onRemove).toHaveBeenCalledWith(1);
    });

    it('切换紧凑行高后重新显露同一远端焦点，仍只挂载视口附近歌曲', () => {
        const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
        act(() => root!.render(React.createElement(AndroidCoverGrid, { items, focusedIndex: 25, onSelect: () => {} })));
        const list = host.querySelector<HTMLElement>('[role="list"]')!;
        list.scrollTo = (options?: ScrollToOptions | number, y?: number) => {
            list.scrollTop = typeof options === 'number' ? y ?? 0 : options?.top ?? 0;
            list.dispatchEvent(new Event('scroll'));
        };
        resize(500);
        expect(host.querySelector('[data-car-cover-index="25"] [aria-current="true"]')).not.toBeNull();
        resize(80);
        expect(host.querySelector('[data-car-cover-index="25"] [aria-current="true"]')).not.toBeNull();
        expect(host.querySelectorAll('[data-car-cover-card]').length).toBeLessThanOrEqual(30);
    });
});
