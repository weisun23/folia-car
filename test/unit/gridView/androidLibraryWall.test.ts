// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import GridView from '../../../src/library/suites/grid/collection/GridView';
import GridMap from '../../../src/library/suites/grid/directory/GridMap';
import { DEFAULT_THEME } from '../../../src/services/baseThemes';

// 真实网格组件：大列表只挂视口缓冲卡，切换浏览方式与隐藏页面不丢原始集合选择。
const platform = vi.hoisted(() => ({ native: true, view: 'wall' as 'wall' | 'grid' }));
vi.mock('../../../src/android/nativeBridge', () => ({ isAndroidCar: () => platform.native }));
vi.mock('../../../src/stores/useHomeLayoutSettingsStore', () => ({ useHomeLayoutSettingsStore: (select: (state: object) => unknown) => select({ androidLibraryView: platform.view }) }));
vi.mock('react-i18next', async importOriginal => ({ ...await importOriginal<typeof import('react-i18next')>(), useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../../../src/hooks/useAndroidCachedCover', () => ({ useAndroidCachedCover: (_cover: string, enabled: boolean) => enabled ? 'blob:cached-android-cover' : undefined }));
vi.mock('../../../src/hooks/useLocalCoverPreloader', () => ({ useLocalCoverPreloader: vi.fn() }));
let root: Root;
let host: HTMLDivElement;
const items = Array.from({ length: 3000 }, (_, id) => ({ id: String(id), name: `收藏 ${id}`, coverUrl: `https://cover.test/${id}.jpg` }));
beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(1024);
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(600);
    Element.prototype.scrollTo = vi.fn();
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
    await act(async () => root.unmount());
    host.remove(); platform.native = true; platform.view = 'wall';
    vi.restoreAllMocks(); vi.unstubAllGlobals();
});

describe('Android 官方四向封面墙', () => {
    it('集合墙只挂视口卡并使用本地缓存封面，轻量网格可立即切换', async () => {
        const props = { title: '大集合', mode: 'collection' as const, items, onBack: vi.fn(), onDone: vi.fn(), theme: DEFAULT_THEME, isDaylight: false };
        await act(async () => root.render(React.createElement(GridView, props)));
        expect(host.querySelector('[data-grid-canvas]')).not.toBeNull();
        const cards = host.querySelectorAll('[data-folia-grid-item-id]');
        expect(cards.length).toBeGreaterThan(0);
        expect(cards.length).toBeLessThan(100);
        expect(host.querySelector('img')?.getAttribute('src')).toBe('blob:cached-android-cover');
        platform.view = 'grid';
        await act(async () => root.render(React.createElement(GridView, props)));
        expect(host.querySelector('[data-grid-canvas]')).toBeNull();
        expect(host.querySelector('[data-car-cover-grid]')).not.toBeNull();
    });

    it('嵌入首页的目录墙保持有限卡片和选择，设置隐藏时保留已解码封面与目录位置', async () => {
        const select = vi.fn();
        const props = { title: '歌单', embedded: true, directoryKey: 'car-wall-fixture', items: items.map(item => ({ ...item, type: 'playlist' as const })), onBack: vi.fn(), onSelectCollection: select, theme: DEFAULT_THEME, isDaylight: false };
        await act(async () => root.render(React.createElement(GridMap, props)));
        const cards = host.querySelectorAll<HTMLElement>('[data-grid-map-item-id]');
        expect(cards.length).toBeGreaterThan(0);
        expect(cards.length).toBeLessThan(100);
        expect(host.querySelector('[data-grid-directory-wall]')?.classList.contains('fixed')).toBe(false);
        expect(host.querySelector('img')?.getAttribute('src')).toBe('blob:cached-android-cover');
        await act(async () => cards[0].querySelector<HTMLElement>('.theme-polaroid-card')!.click());
        expect(select).toHaveBeenCalledWith(expect.objectContaining({ id: cards[0].dataset.gridMapItemId }), expect.any(Number));
        const firstCover = host.querySelector('img');
        await act(async () => root.render(React.createElement(GridMap, { ...props, isInteractive: false })));
        expect(host.querySelectorAll('[data-grid-map-item-id]')).toHaveLength(cards.length);
        expect(host.querySelector('img')).toBe(firstCover);
        expect(host.querySelector('[data-grid-directory-wall]')).not.toBeNull();
        await act(async () => root.render(React.createElement(GridMap, props)));
        expect(host.querySelectorAll('[data-grid-map-item-id]').length).toBeGreaterThan(0);
    });
});
