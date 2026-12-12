// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import HomePage, { OPTIONS } from '../../../src/components/modal/settings/pages/HomePage';
import { useHomeLayoutSettingsStore } from '../../../src/stores/useHomeLayoutSettingsStore';

// 使用真实设置Row／分段按钮与store验证修改立即生效；其余曲库选项隔离在边界外。
const platform = vi.hoisted(() => ({ android: true }));
vi.mock('../../../src/android/nativeBridge', () => ({ isAndroidCar: () => platform.android }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../../../src/i18n/config', () => ({ default: { t: (key: string) => key } }));
vi.mock('../../../src/library/app/gridLibraryActive', () => ({ isGridLibraryActive: () => true, useIsGridLibraryActive: () => false }));
vi.mock('../../../src/services/onlineMusic/omni', () => ({ omni: { getActiveCapabilities: () => ({ explore: true }) } }));
vi.mock('../../../src/stores/useOnlineProviderAccountStore', () => ({ useOnlineProviderAccountStore: (selector: () => unknown) => selector() }));
vi.mock('../../../src/components/modal/settings/pages/pictures', () => ({ GridCardsPreview: () => null, HomeCardStylePicture: () => null }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
beforeEach(() => { platform.android = true; localStorage.clear(); useHomeLayoutSettingsStore.setState({ androidLibraryView: 'wall' }); });
afterEach(() => { act(() => root?.unmount()); root = undefined; document.body.textContent = ''; });
const render = () => {
    const host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    act(() => root!.render(React.createElement(HomePage)));
    return host;
};

describe('设置中的默认曲库浏览方式', () => {
    it('切歌跟随默认关闭，手动开启只记录设备选择，不影响歌曲墙布局', () => {
        const host = render();
        const toggle = host.querySelector<HTMLButtonElement>('[data-settings-row="androidFollowPlaying"] [role="switch"]');
        expect(toggle?.getAttribute('aria-checked')).toBe('false');
        act(() => toggle!.click());
        expect(localStorage.getItem('android_follow_playing')).toBe('true');
        expect(useHomeLayoutSettingsStore.getState().androidLibraryView).toBe('wall');
    });
    it('歌单目录与歌单内歌曲分别保存，修改目录不改变歌曲墙', () => {
        const host = render();
        const row = host.querySelector('[data-settings-row="androidDirectoryView"]');
        expect(row).not.toBeNull();
        const grid = Array.from(row!.querySelectorAll('button')).find(button => button.textContent === 'options.androidLibraryViewGrid')!;
        act(() => grid.click());
        expect(useHomeLayoutSettingsStore.getState().androidDirectoryView).toBe('grid');
        expect(useHomeLayoutSettingsStore.getState().androidLibraryView).toBe('wall');
    });
    it('Android可从四向墙改纵向，当前值与本机保存值同步', () => {
        const host = render();
        const row = host.querySelector('[data-settings-row="androidLibraryView"]');
        expect(row).not.toBeNull();
        const buttons = Array.from(row!.querySelectorAll('button'));
        expect(buttons.map(button => button.textContent)).toContain('options.androidLibraryViewGrid');
        const grid = buttons.find(button => button.textContent === 'options.androidLibraryViewGrid')!;
        act(() => grid.click());
        expect(grid.getAttribute('aria-pressed')).toBe('true');
        expect(useHomeLayoutSettingsStore.getState().androidLibraryView).toBe('grid');
        expect(localStorage.getItem('android_library_view')).toBe('grid');
    });

    it('普通Web没有设备专属选项，设置搜索也按同一可见条件过滤', () => {
        platform.android = false;
        expect(render().querySelector('[data-settings-row="androidLibraryView"]')).toBeNull();
        const option = OPTIONS.find(item => item.id === 'androidLibraryView');
        expect(option).toBeDefined();
        expect(option!.available?.()).toBe(false);
    });

    it('同一浏览方式选项可保存随机卡片墙', () => {
        const host = render();
        const mosaic = Array.from(host.querySelectorAll<HTMLButtonElement>('[data-settings-row="androidLibraryView"] button')).find(button => button.textContent === 'options.androidLibraryViewMosaic');
        expect(mosaic).toBeDefined();
        act(() => mosaic!.click());
        expect(useHomeLayoutSettingsStore.getState().androidLibraryView).toBe('mosaic');
        expect(localStorage.getItem('android_library_view')).toBe('mosaic');
    });
});
