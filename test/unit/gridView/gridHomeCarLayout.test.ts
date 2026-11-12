// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import DesktopGrid3DSurface from '../../../src/library/suites/grid/home/DesktopGrid3DSurface';
import { DEFAULT_THEME } from '../../../src/services/baseThemes';

// 验证车机目录工具栏按自然流占位，按钮变大后也不再覆盖封面。
const platform = vi.hoisted(() => ({ native: true, view: 'grid' as 'wall' | 'grid' }));
vi.mock('../../../src/android/nativeBridge', () => ({ isAndroidCar: () => platform.native }));
vi.mock('../../../src/stores/useHomeLayoutSettingsStore', () => ({ useHomeLayoutSettingsStore: (select: (state: object) => unknown) => select({ androidDirectoryView: platform.view, androidLibraryView: 'wall' }) }));
vi.mock('../../../src/hooks/useReducedMotionFor', () => ({ useReducedMotionFor: () => true }));
vi.mock('../../../src/hooks/useHomeCardPosition', () => ({ useHomeCardPosition: (_scope: unknown, _items: unknown, focusedIndex: number, onFocusedIndexChange: unknown) => ({ focusedIndex, onFocusedIndexChange }) }));
vi.mock('../../../src/library/core/collection/useHiddenCollections', () => ({ useHiddenCollections: () => ({ hiddenIds: [], toggleHidden: vi.fn() }) }));
vi.mock('../../../src/library/suites/grid/directory/GridMap', () => ({ default: ({ embedded, items, onSelectCollection }: any) => React.createElement('button', { 'data-directory-wall': embedded, onClick: () => onSelectCollection(items[0].rawCollection, 0) }, '打开封面') }));
vi.mock('../../../src/library/suites/grid/home/Grid3DSlider', () => ({ Grid3DSlider: () => React.createElement('div', { 'data-desktop-slider': true }) }));
vi.mock('../../../src/library/suites/grid/shared/AndroidCoverGrid', () => ({ AndroidCoverGrid: () => React.createElement('div', { 'data-native-covers': true }) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
afterEach(() => {
    act(() => root?.unmount()); root = undefined; document.body.replaceChildren(); platform.native = true; platform.view = 'grid';
    document.documentElement.removeAttribute('data-folia-car');
    document.head.querySelector('[data-home-layout-test]')?.remove();
});

describe('车机首页目录自然流', () => {
    it('车机四向墙复用官方目录，点击封面继续打开原集合，切回轻量网格立即生效', () => {
        platform.view = 'wall';
        const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
        const item = { id: 'test-playlist', name: '测试歌单' };
        const selected = vi.fn(); const focused = vi.fn();
        const props = { title: '本地', mapButtonLabel: '目录', items: [item], focusedIndex: 0, onFocusedIndexChange: focused,
            onSelect: selected, theme: DEFAULT_THEME, isDaylight: false };
        act(() => root!.render(React.createElement(DesktopGrid3DSurface, props)));
        expect(host.querySelector('[data-directory-wall="true"]')).not.toBeNull();
        expect(host.querySelector('[data-native-covers]')).toBeNull();
        expect(host.querySelector('[data-desktop-slider]')).toBeNull();
        act(() => host.querySelector<HTMLButtonElement>('[data-directory-wall]')!.click());
        expect(selected).toHaveBeenCalledWith(item, 0);
        expect(focused).toHaveBeenCalledWith(0);
        platform.view = 'grid';
        act(() => root!.render(React.createElement(DesktopGrid3DSurface, props)));
        expect(host.querySelector('[data-native-covers]')).not.toBeNull();
        expect(host.querySelector('[data-directory-wall]')).toBeNull();
    });
    it.each([true, false])('Native=%s保留目录动作与对应平台布局', native => {
        platform.native = native;
        if (native) document.documentElement.setAttribute('data-folia-car', 'true');
        const style = document.createElement('style');
        style.dataset.homeLayoutTest = 'true';
        style.textContent = readFileSync('src/android/car.css', 'utf8');
        document.head.append(style);
        const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
        const selectTab = vi.fn(); const selectAction = vi.fn();
        act(() => root!.render(React.createElement(DesktopGrid3DSurface, { title: '本地', mapButtonLabel: '目录', items: [],
            focusedIndex: 0, onFocusedIndexChange: vi.fn(), onSelect: vi.fn(), theme: DEFAULT_THEME, isDaylight: false,
            tabs: [{ id: 'folders', label: '文件夹', onClick: selectTab }], actions: [{ id: 'add', label: '添加目录', onClick: selectAction }],
        })));
        const toolbar = host.querySelector('[data-car-home-directory-toolbar]') ?? host.querySelector('.pointer-events-none')!;
        if (native) {
            expect(getComputedStyle(toolbar).position).toBe('relative');
            expect(getComputedStyle(host.querySelector('[data-car-home-directory-spacer]')!).display).toBe('none');
            const content = host.querySelector<HTMLElement>('[data-car-home-gallery-content]')!;
            expect(content.className).not.toContain('absolute');
            expect(getComputedStyle(content).bottom).toBe('auto');
            expect(getComputedStyle(host.querySelector('[data-car-directory-tabs]')!).minHeight).toBe('52px');
            for (const button of toolbar.querySelectorAll('button')) expect(getComputedStyle(button).minHeight).toBe('48px');
        } else {
            expect(host.querySelector('[data-car-home-gallery-content]')).toBeNull();
            expect(host.querySelector('[data-desktop-slider]')).not.toBeNull();
        }
        act(() => { toolbar.querySelector('[role="tab"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true })); toolbar.querySelectorAll('button')[native ? 1 : 2].click(); });
        expect(selectTab).toHaveBeenCalledOnce();
        expect(selectAction).toHaveBeenCalledOnce();
    });
});
