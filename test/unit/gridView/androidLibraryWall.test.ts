// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import GridView from '../../../src/library/suites/grid/collection/GridView';
import GridMap from '../../../src/library/suites/grid/directory/GridMap';
import { DEFAULT_THEME } from '../../../src/services/baseThemes';
import { androidLibraryMoving } from '../../../src/stores/motionSignals';
import { useAppViewStore } from '../../../src/stores/useAppViewStore';
import { useLibraryBrowseSessionStore } from '../../../src/library/core/shared/useLibraryBrowseSessionStore';
import { createStaticCollectionResource } from '../../../src/library/core/collection/resource/staticCollectionResource.service';
import type { SongResult } from '../../../src/types';

// 真实网格组件：大列表只挂视口缓冲卡，切换浏览方式与隐藏页面不丢原始集合选择。
const platform = vi.hoisted(() => ({ native: true, view: 'wall' as 'wall' | 'grid' | 'mosaic' }));
const motionProbe = vi.hoisted(() => ({ values: [] as Array<import('framer-motion').MotionValue<number>> }));
// 保留真实 MotionValue 与墙的订阅，只截获实例以驱动手势/惯性共用的实际位移入口。
vi.mock('framer-motion', async importOriginal => {
    const actual = await importOriginal<typeof import('framer-motion')>();
    return { ...actual, useMotionValue: (initial: number) => { const value = actual.useMotionValue(initial); motionProbe.values.push(value); return value; } };
});
vi.mock('../../../src/android/nativeBridge', () => ({ isAndroidCar: () => platform.native }));
vi.mock('../../../src/stores/useHomeLayoutSettingsStore', () => ({ useHomeLayoutSettingsStore: (select: (state: object) => unknown) => select({ androidLibraryView: platform.view }) }));
vi.mock('react-i18next', async importOriginal => ({ ...await importOriginal<typeof import('react-i18next')>(), useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../../../src/hooks/useAndroidCachedCover', async importOriginal => ({ ...await importOriginal<typeof import('../../../src/hooks/useAndroidCachedCover')>(), useAndroidCachedCover: (_cover: string, enabled: boolean) => enabled ? 'blob:cached-android-cover' : undefined }));
vi.mock('../../../src/hooks/useLocalCoverPreloader', () => ({ useLocalCoverPreloader: vi.fn() }));
let root: Root;
let host: HTMLDivElement;
const items = Array.from({ length: 3000 }, (_, id) => ({ id: String(id), name: `收藏 ${id}`, coverUrl: `https://cover.test/${id}.jpg` }));
beforeEach(() => {
    motionProbe.values = [];
    useAppViewStore.setState({ commandFilter: null, isCommandFilterOpen: false });
    useLibraryBrowseSessionStore.setState({ sessions: {} });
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
    delete window.__foliaCarClosePopup;
    vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals();
});

describe('Android 官方四向封面墙', () => {
    it.each(['directory', 'collection'] as const)('%s拼贴在远处拖动后筛选同一个0号焦点仍定位命中，补页不触发定位', async surface => {
        vi.useFakeTimers(); platform.view = 'mosaic';
        const props = { title: '远处筛选', items, onBack: vi.fn(), onDone: vi.fn(), onSelectCollection: vi.fn(), theme: DEFAULT_THEME, isDaylight: false };
        const render = (nextItems: typeof items) => surface === 'directory'
            ? root.render(React.createElement(GridMap, { ...props, items: nextItems, embedded: true, directoryKey: 'mosaic-search' }))
            : root.render(React.createElement(GridView, { ...props, items: nextItems, mode: 'collection' }));
        await act(async () => render(items.slice(0, 24)));
        const [x, y] = motionProbe.values.slice(-2);
        await act(async () => { x.set(-10000); y.set(-10000); });
        expect(host.querySelector('[data-car-mosaic-card]')).toBeNull();
        await act(async () => render(items));
        expect(x.get()).toBe(-10000);
        await act(async () => useAppViewStore.getState().commandFilter!.setQuery('收藏 0'));
        await act(async () => { await vi.advanceTimersByTimeAsync(100); });
        expect(host.querySelector('[data-car-cover-index="0"]')).not.toBeNull();
        expect(x.get()).not.toBe(-10000);
    });

    it('拼贴目录的管理隐藏复用显隐按钮而不打开歌单', async () => {
        platform.view = 'mosaic';
        const onTogglePlaylistHidden = vi.fn(), onSelectCollection = vi.fn();
        await act(async () => root.render(React.createElement(GridMap, { title: '显隐', embedded: true, directoryKey: 'mosaic-hide', items: [{ id: 'p', type: 'playlist', name: '歌单' }], onBack: vi.fn(), onSelectCollection, onTogglePlaylistHidden, theme: DEFAULT_THEME, isDaylight: false })));
        await act(async () => host.querySelector<HTMLButtonElement>('[data-car-home-wall-toolbar] button[aria-expanded]')!.click());
        const manage = Array.from(host.querySelectorAll('button')).find(button => button.textContent === 'home.hidePlaylists')!;
        await act(async () => manage.click());
        const hide = host.querySelector<HTMLButtonElement>('[data-car-mosaic-card] button[aria-label="home.hidePlaylist"]');
        expect(hide).not.toBeNull();
        await act(async () => hide!.click());
        expect(onTogglePlaylistHidden).toHaveBeenCalledWith(expect.objectContaining({ id: 'p' }));
        expect(onSelectCollection).not.toHaveBeenCalled();
    });
    it.each(['directory', 'collection'] as const)('%s可切入多尺寸拼贴，并保留当前业务选择与隐藏封面', async surface => {
        platform.view = 'mosaic';
        const select = vi.fn();
        const props = { title: '拼贴', items, onBack: vi.fn(), onDone: vi.fn(), onSelectCollection: select, theme: DEFAULT_THEME, isDaylight: false };
        const render = (isInteractive: boolean) => surface === 'directory'
            ? root.render(React.createElement(GridMap, { ...props, embedded: true, directoryKey: 'mosaic-host', isInteractive }))
            : root.render(React.createElement(GridView, { ...props, mode: 'collection', isInteractive }));
        await act(async () => render(true));
        expect(host.querySelector('[data-car-mosaic-wall]')).not.toBeNull();
        expect(host.querySelector('[data-grid-canvas], [data-grid-map-canvas]')).toBeNull();
        const cards = host.querySelectorAll('[data-car-mosaic-card]');
        expect(cards.length).toBeGreaterThan(0); expect(cards.length).toBeLessThan(100);
        await act(async () => (cards[0].querySelector('[data-car-mosaic-select]') as HTMLButtonElement).click());
        expect(select).toHaveBeenCalledWith(expect.objectContaining({ id: cards[0].getAttribute('data-car-cover-index') }), ...(surface === 'directory' ? [expect.any(Number)] : []));
        const image = host.querySelector('img');
        await act(async () => render(false));
        expect(host.querySelector('img')).toBe(image);
        expect(androidLibraryMoving.get()).toBe(false);
        platform.view = 'wall';
        await act(async () => render(true));
        expect(host.querySelector('[data-car-mosaic-wall]')).toBeNull();
        expect(host.querySelector('[data-grid-canvas], [data-grid-map-canvas]')).not.toBeNull();
    });
    it('歌曲工具栏直接打开当前歌单筛选，空歌单也保留入口且 Web 不增加按钮', async () => {
        const props = { title: '搜索入口', mode: 'tracks' as const, onBack: vi.fn(), onDone: vi.fn(), theme: DEFAULT_THEME, isDaylight: false };
        await act(async () => root.render(React.createElement(GridView, props)));
        const trigger = host.querySelector<HTMLButtonElement>('[data-car-collection-search]');
        expect(trigger).not.toBeNull();
        expect(trigger?.getAttribute('aria-label')).toBe('home.gridSearchPlaceholder');
        const seq = useAppViewStore.getState().commandPaletteRequest.seq;
        await act(async () => trigger!.click());
        expect(useAppViewStore.getState().commandPaletteRequest).toEqual({ seq: seq + 1, kind: 'filter' });
        expect(useAppViewStore.getState().commandFilter).not.toBeNull();
        platform.native = false;
        await act(async () => root.render(React.createElement(GridView, props)));
        expect(host.querySelector('[data-car-collection-search]')).toBeNull();
    });

    it.each(['晨光', '歌手乙', '专辑丙'])('直接搜索复用曲目筛选，系统返回先清除 %s 并恢复整张歌单', async query => {
        vi.useFakeTimers();
        const tracks = [
            { id: 'a', name: '晨光', artists: [{ id: 'artist-a', name: '歌手甲' }], album: { id: 'album-a', name: '专辑甲' } },
            { id: 'b', name: '夜风', artists: [{ id: 'artist-b', name: '歌手乙' }], album: { id: 'album-b', name: '专辑乙' } },
            { id: 'c', name: '山雨', artists: [{ id: 'artist-c', name: '歌手丙' }], album: { id: 'album-c', name: '专辑丙' } },
        ].map(track => ({ ...track, durationMs: 1000, sourceRef: { kind: 'online', providerId: 'netease', mediaId: track.id } } as SongResult));
        const resource = createStaticCollectionResource('car-search-tracks', tracks);
        const previous = vi.fn(() => false); window.__foliaCarClosePopup = previous;
        const onBack = vi.fn();
        const props = { title: `搜索-${query}`, mode: 'tracks' as const, resource, onBack, onDone: vi.fn(), theme: DEFAULT_THEME, isDaylight: false };
        await act(async () => root.render(React.createElement(GridView, props)));
        expect(host.querySelectorAll('[data-folia-grid-item-id]')).toHaveLength(3);
        await act(async () => useAppViewStore.getState().commandFilter!.setQuery(query));
        await act(async () => { await vi.advanceTimersByTimeAsync(100); });
        expect(host.querySelectorAll('[data-folia-grid-item-id]')).toHaveLength(1);
        const closeSearch = window.__foliaCarClosePopup;
        expect(closeSearch).not.toBe(previous);
        const blocker = document.createElement('div'); blocker.dataset.foliaKeyboardWindow = 'true'; document.body.append(blocker);
        expect(closeSearch?.()).toBe(false);
        expect(useAppViewStore.getState().commandFilter!.getQuery()).toBe(query);
        blocker.remove();
        await act(async () => expect(closeSearch?.()).toBe(true));
        await act(async () => { await vi.advanceTimersByTimeAsync(100); });
        expect(host.querySelectorAll('[data-folia-grid-item-id]')).toHaveLength(3);
        expect(useAppViewStore.getState().commandFilter!.getQuery()).toBe('');
        expect(window.__foliaCarClosePopup).toBe(previous);
        expect(closeSearch?.()).toBe(false);
        expect(onBack).not.toHaveBeenCalled();
        resource.dispose();
    });

    it.each([
        ['directory', true], ['directory', false], ['collection', true], ['collection', false],
    ] as const)('%s 墙实际位移到停稳只切换共享门控，隐藏立即释放，Android=%s', async (wall, android) => {
        vi.useFakeTimers(); platform.native = android;
        const props = { title: '运动门控', items: items.slice(0, 6), onBack: vi.fn(), onDone: vi.fn(), onSelectCollection: vi.fn(), theme: DEFAULT_THEME, isDaylight: false };
        const render = (isInteractive: boolean) => wall === 'directory'
            ? root.render(React.createElement(GridMap, { ...props, embedded: true, directoryKey: `motion-${wall}-${android}`, isInteractive }))
            : root.render(React.createElement(GridView, { ...props, mode: 'collection', navigationKey: `motion-${wall}-${android}`, isInteractive }));
        await act(async () => render(true));
        const [dragX, dragY] = motionProbe.values;
        expect(androidLibraryMoving.get()).toBe(false);
        dragX.set(dragX.get());
        expect(androidLibraryMoving.get()).toBe(false);
        dragX.set(dragX.get() + 12);
        expect(androidLibraryMoving.get()).toBe(android);
        await vi.advanceTimersByTimeAsync(150);
        dragY.set(dragY.get() - 12);
        await vi.advanceTimersByTimeAsync(199);
        expect(androidLibraryMoving.get()).toBe(android);
        await vi.advanceTimersByTimeAsync(1);
        expect(androidLibraryMoving.get()).toBe(false);
        dragX.set(dragX.get() + 12);
        expect(androidLibraryMoving.get()).toBe(android);
        await act(async () => render(false));
        expect(androidLibraryMoving.get()).toBe(false);
    });

    it.each([true, false])('长目录标题、描述、简介和计数保持约定卡框，Android=%s', android => {
        platform.native = android;
        const longText = '很长的中文目录、艺人和专辑 Long English playlist title '.repeat(10);
        const directoryItems = [{ id: 'long-folder', type: 'folder' as const, name: longText, path: longText, description: longText, summary: longText, trackCount: 3000 }];
        act(() => root.render(React.createElement(GridMap, { title: '歌单', embedded: true, directoryKey: 'car-long-card-fixture', items: directoryItems, onBack: vi.fn(), onSelectCollection: vi.fn(), theme: DEFAULT_THEME, isDaylight: false })));
        const card = host.querySelector<HTMLElement>('.theme-polaroid-card')!;
        expect(card.style.width).toBe('220px');
        expect(card.style.height).toBe(android ? '320px' : 'auto');
        expect(card.style.overflow).toBe(android ? 'hidden' : '');
        const photo = card.firstElementChild as HTMLElement;
        expect(photo.style.width).toBe(android ? '194px' : '');
        expect(photo.style.height).toBe(android ? '194px' : '');
    });

    it('嵌入目录列表的原生返回只关闭本地层，墙保持且恢复前一返回处理器', async () => {
        const previous = vi.fn(() => false); window.__foliaCarClosePopup = previous;
        const onBack = vi.fn();
        await act(async () => root.render(React.createElement(GridMap, { title: '歌单', embedded: true, directoryKey: 'car-wall-back-fixture', items: items.slice(0, 2), onBack, onSelectCollection: vi.fn(), theme: DEFAULT_THEME, isDaylight: false })));
        expect(window.__foliaCarClosePopup).toBe(previous);
        const trigger = host.querySelector<HTMLButtonElement>('[data-car-home-wall-toolbar] button[aria-label="playlist.viewCollections"]')!;
        await act(async () => trigger.click());
        expect(host.querySelector('[data-testid="side-panel-list"]')).not.toBeNull();
        const closeLocalLayer = window.__foliaCarClosePopup;
        expect(closeLocalLayer).not.toBe(previous);
        await act(async () => expect(closeLocalLayer?.()).toBe(true));
        expect(trigger.getAttribute('aria-expanded')).toBe('false');
        expect(host.querySelector('[data-grid-directory-wall]')).not.toBeNull();
        expect(window.__foliaCarClosePopup).toBe(previous);
        expect(closeLocalLayer?.()).toBe(false);
        expect(onBack).not.toHaveBeenCalled();
        expect(previous).not.toHaveBeenCalled();
    });

    it('上层窗口及不可交互设置页不被目录墙的本地原生返回抢占', async () => {
        const previous = vi.fn(() => false); window.__foliaCarClosePopup = previous;
        const props = { title: '歌单', embedded: true, directoryKey: 'car-wall-back-blocked', items: items.slice(0, 2), onBack: vi.fn(), onSelectCollection: vi.fn(), theme: DEFAULT_THEME, isDaylight: false };
        await act(async () => root.render(React.createElement(GridMap, props)));
        const trigger = host.querySelector<HTMLButtonElement>('[data-car-home-wall-toolbar] button[aria-label="playlist.viewCollections"]')!;
        await act(async () => trigger.click());
        const closeLocalLayer = window.__foliaCarClosePopup;
        const blocker = document.createElement('div'); blocker.dataset.foliaKeyboardWindow = 'true'; document.body.append(blocker);
        await act(async () => expect(closeLocalLayer?.()).toBe(false));
        expect(trigger.getAttribute('aria-expanded')).toBe('true');
        blocker.remove();
        await act(async () => root.render(React.createElement(GridMap, { ...props, isInteractive: false })));
        expect(window.__foliaCarClosePopup).toBe(previous);
        expect(closeLocalLayer?.()).toBe(false);
    });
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
