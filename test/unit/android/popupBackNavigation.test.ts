// @vitest-environment jsdom
import React, { act, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CustomSelect } from '@/components/shared/CustomSelect';
import { Popover } from '@/components/modal/settings/kit/Popover';
import { installAndroidBackNavigation } from '@/android/backNavigation';
import { APP_HISTORY_SESSION } from '@/hooks/navigationHistoryJournal';
import { useSettingsModalStore } from '@/stores/useSettingsModalStore';

// 挂载真实下拉与颜色层，验证原生返回只关闭当前弹出层，不借用键盘或选择事件。
const platform = vi.hoisted(() => ({ android: true }));
vi.mock('@/android/nativeBridge', async importOriginal => ({
    ...await importOriginal<typeof import('@/android/nativeBridge')>(),
    isAndroidCar: () => platform.android,
}));
vi.mock('@/hooks/useReducedMotionFor', () => ({ useReducedMotionFor: () => true }));
vi.mock('react-i18next', async importOriginal => ({
    ...await importOriginal<typeof import('react-i18next')>(),
    useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
let dispose: (() => void) | undefined;
const changes = vi.fn();
const options = [{ value: 'a', label: '甲' }, { value: 'b', label: '乙' }];
const select = () => React.createElement(CustomSelect, { value: 'a', options, onChange: changes });
const render = (element: React.ReactElement) => {
    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    act(() => root!.render(element));
    return host;
};
const pressBack = () => {
    let handled: boolean | undefined;
    act(() => { handled = window.__foliaCarHandleBack?.(); });
    return handled;
};
const click = (button: HTMLElement) => act(() => button.click());
const popup = () => window.__foliaCarClosePopup;

function NestedPopup(): React.ReactElement {
    const anchorRef = useRef<HTMLButtonElement>(null);
    const [open, setOpen] = useState(false);
    return React.createElement('div', { className: 'st-window' },
        React.createElement('button', { ref: anchorRef, onClick: () => setOpen(true), 'data-open-color': '' }, '颜色'),
        React.createElement(Popover, { open, anchorRef, onClose: () => setOpen(false), 'aria-label': '配色', children: select() }));
}

beforeEach(() => {
    platform.android = true;
    changes.mockClear();
    useSettingsModalStore.getState().closeSettings();
    window.history.replaceState({ appHistorySession: APP_HISTORY_SESSION, appHistoryIndex: 1, view: 'home' }, '');
});
afterEach(() => {
    act(() => root?.unmount());
    root = undefined;
    dispose?.();
    delete window.__foliaCarClosePopup;
    document.body.replaceChildren();
    vi.restoreAllMocks();
});

describe('原生顶层弹出控件返回', () => {
    it('下拉打开时先关下拉，再关设置，最后才后退页面历史', () => {
        useSettingsModalStore.getState().openSettings();
        const host = render(select());
        const trigger = host.querySelector<HTMLButtonElement>('[role="combobox"]')!;
        const back = vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
        dispose = installAndroidBackNavigation();
        click(trigger);
        expect(trigger.getAttribute('aria-expanded')).toBe('true');
        expect(pressBack()).toBe(true);
        expect(trigger.getAttribute('aria-expanded')).toBe('false');
        expect(changes).not.toHaveBeenCalled();
        expect(useSettingsModalStore.getState().settingsModalState.isOpen).toBe(true);
        expect(back).not.toHaveBeenCalled();
        expect(pressBack()).toBe(true);
        expect(useSettingsModalStore.getState().settingsModalState.isOpen).toBe(false);
        expect(pressBack()).toBe(true);
        expect(back).toHaveBeenCalledOnce();
    });

    it('子下拉关闭后恢复父颜色层回调，过期子回调不重复关闭', () => {
        useSettingsModalStore.getState().openSettings();
        dispose = installAndroidBackNavigation();
        const host = render(React.createElement(NestedPopup));
        click(host.querySelector<HTMLButtonElement>('[data-open-color]')!);
        const parentClose = popup();
        expect(parentClose).toBeTypeOf('function');
        const trigger = host.querySelector<HTMLButtonElement>('[role="combobox"]')!;
        click(trigger);
        const childClose = popup();
        expect(childClose).toBeTypeOf('function');
        expect(childClose).not.toBe(parentClose);
        expect(pressBack()).toBe(true);
        expect(trigger.getAttribute('aria-expanded')).toBe('false');
        expect(popup()).toBe(parentClose);
        expect(childClose?.()).toBe(false);
        expect(pressBack()).toBe(true);
        expect(parentClose?.()).toBe(false);
        expect(popup()).toBeUndefined();
        expect(useSettingsModalStore.getState().settingsModalState.isOpen).toBe(true);
        expect(pressBack()).toBe(true);
        expect(useSettingsModalStore.getState().settingsModalState.isOpen).toBe(false);
    });

    it('销毁非当前层不会覆盖当前回调，当前层销毁后恢复先前入口', () => {
        const previous = () => false;
        window.__foliaCarClosePopup = previous;
        const host = render(select());
        click(host.querySelector<HTMLButtonElement>('[role="combobox"]')!);
        const current = popup();
        const other = () => false;
        window.__foliaCarClosePopup = other;
        act(() => root!.unmount());
        root = undefined;
        expect(popup()).toBe(other);
        expect(current?.()).toBe(false);
        delete window.__foliaCarClosePopup;
        const nextHost = render(select());
        window.__foliaCarClosePopup = previous;
        click(nextHost.querySelector<HTMLButtonElement>('[role="combobox"]')!);
        act(() => root!.unmount());
        root = undefined;
        expect(popup()).toBe(previous);
    });

    it('弹出层回调返回false时继续关闭设置，不能永久吞掉返回', () => {
        useSettingsModalStore.getState().openSettings();
        window.__foliaCarClosePopup = () => false;
        dispose = installAndroidBackNavigation();
        expect(pressBack()).toBe(true);
        expect(useSettingsModalStore.getState().settingsModalState.isOpen).toBe(false);
        window.history.replaceState({ appHistorySession: APP_HISTORY_SESSION, appHistoryIndex: 0, view: 'home' }, '');
        expect(pressBack()).toBe(false);
    });

    it('普通Web打开下拉和颜色层时不注册或覆盖原生回调', () => {
        platform.android = false;
        const previous = () => false;
        window.__foliaCarClosePopup = previous;
        const host = render(React.createElement(NestedPopup));
        click(host.querySelector<HTMLButtonElement>('[data-open-color]')!);
        click(host.querySelector<HTMLButtonElement>('[role="combobox"]')!);
        expect(popup()).toBe(previous);
    });
});
