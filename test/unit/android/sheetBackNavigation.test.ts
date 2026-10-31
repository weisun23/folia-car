// @vitest-environment jsdom
import React, { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Sheet from '@/components/shared/Sheet';
import TextInputDialog from '@/components/shared/TextInputDialog';
import ConfirmDialog from '@/components/shared/ConfirmDialog';
import { CustomSelect } from '@/components/shared/CustomSelect';
import { installAndroidBackNavigation } from '@/android/backNavigation';
import { useSettingsModalStore } from '@/stores/useSettingsModalStore';
import { APP_HISTORY_SESSION } from '@/hooks/navigationHistoryJournal';

// 系统返回必须经由真实 Sheet 的关闭契约，保留输入取消、保存询问和处理中禁止关闭的语义。
vi.mock('@/hooks/useReducedMotionFor', () => ({ useReducedMotionFor: () => true }));
vi.mock('@/android/nativeBridge', async importOriginal => ({
    ...await importOriginal<typeof import('@/android/nativeBridge')>(), isAndroidCar: () => true,
}));
vi.mock('react-i18next', async importOriginal => ({
    ...await importOriginal<typeof import('react-i18next')>(),
    useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
let dispose: (() => void) | undefined;
const confirmed = vi.fn();
const render = (element: React.ReactElement) => {
    if (!root) {
        const host = document.createElement('div');
        document.body.append(host);
        root = createRoot(host);
    }
    act(() => root!.render(element));
};
const pressBack = () => {
    let handled: boolean | undefined;
    act(() => { handled = window.__foliaCarHandleBack?.(); });
    return handled;
};
const activeTitles = () => [...document.querySelectorAll('[data-folia-sheet="true"] h2')].map(node => node.textContent);

function Input(): React.ReactElement {
    const [open, setOpen] = useState(true);
    return React.createElement(TextInputDialog, { isOpen: open, title: '新建歌单', onClose: () => setOpen(false), onConfirm: confirmed });
}

function DirtyEditor({ saving = false }: { saving?: boolean }): React.ReactElement {
    const [open, setOpen] = useState(true);
    const [asking, setAsking] = useState(false);
    // 与歌词过滤窗口相同：关闭已修改草稿先询问，取消询问后保留编辑器。
    return React.createElement(Sheet, {
        isOpen: open, title: '未保存的编辑器', closeDisabled: saving, onClose: () => setAsking(true),
        children: React.createElement(ConfirmDialog, {
            isOpen: asking, title: '保存修改？', onClose: () => setAsking(false),
            onConfirm: () => { confirmed(); setAsking(false); setOpen(false); },
        }),
    });
}

beforeEach(() => {
    confirmed.mockClear();
    useSettingsModalStore.getState().openSettings();
    window.history.replaceState({ appHistoryIndex: 1, appHistorySession: APP_HISTORY_SESSION, view: 'home' }, '');
    dispose = installAndroidBackNavigation();
});
afterEach(() => {
    act(() => root?.unmount());
    root = undefined;
    dispose?.();
    delete window.__foliaCarClosePopup;
    delete window.__foliaCarCloseSettingsSubview;
    useSettingsModalStore.getState().closeSettings();
    document.body.replaceChildren();
    vi.restoreAllMocks();
});

describe('Android Sheet 逐层返回', () => {
    it('取消新建输入框后再关闭设置，不触发提交也不越过历史', () => {
        render(React.createElement(Input));
        const back = vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
        expect(document.activeElement?.tagName).toBe('INPUT');
        expect(pressBack()).toBe(true);
        expect(activeTitles()).toEqual([]);
        expect(confirmed).not.toHaveBeenCalled();
        expect(useSettingsModalStore.getState().settingsModalState.isOpen).toBe(true);
        expect(back).not.toHaveBeenCalled();
        expect(pressBack()).toBe(true);
        expect(useSettingsModalStore.getState().settingsModalState.isOpen).toBe(false);
    });

    it('未保存编辑先出现确认，下一次仅取消确认并保留草稿编辑器', () => {
        render(React.createElement(DirtyEditor));
        const closeSubview = vi.fn(() => true);
        window.__foliaCarCloseSettingsSubview = closeSubview;
        expect(pressBack()).toBe(true);
        expect(activeTitles()).toEqual(['未保存的编辑器', '保存修改？']);
        expect(closeSubview).not.toHaveBeenCalled();
        expect(pressBack()).toBe(true);
        expect(activeTitles()).toEqual(['未保存的编辑器']);
        expect(confirmed).not.toHaveBeenCalled();
        expect(pressBack()).toBe(true);
        expect(activeTitles()).toEqual(['未保存的编辑器', '保存修改？']);
        expect(useSettingsModalStore.getState().settingsModalState.isOpen).toBe(true);
    });

    it('closeDisabled 消费返回并保持当前层，解除禁止后使用最新关闭动作', () => {
        const closed = vi.fn();
        render(React.createElement(Sheet, { isOpen: true, title: '保存中', closeDisabled: true, onClose: confirmed, children: '内容' }));
        expect(pressBack()).toBe(true);
        expect(activeTitles()).toEqual(['保存中']);
        expect(confirmed).not.toHaveBeenCalled();
        expect(useSettingsModalStore.getState().settingsModalState.isOpen).toBe(true);
        render(React.createElement(Sheet, { isOpen: true, title: '保存中', closeDisabled: false, onClose: closed, children: '内容' }));
        expect(pressBack()).toBe(true);
        expect(closed).toHaveBeenCalledOnce();
        expect(confirmed).not.toHaveBeenCalled();
    });

    it('未保存编辑正在保存时不触发询问，也不关闭底层设置', () => {
        render(React.createElement(DirtyEditor, { saving: true }));
        expect(pressBack()).toBe(true);
        expect(activeTitles()).toEqual(['未保存的编辑器']);
        expect(useSettingsModalStore.getState().settingsModalState.isOpen).toBe(true);
    });

    it('Sheet 内下拉先收起，下次才触发 Sheet 关闭守卫', () => {
        render(React.createElement(Sheet, {
            isOpen: true, title: '编辑器', onClose: confirmed,
            children: React.createElement(CustomSelect, { value: 'a', options: [{ value: 'a', label: '甲' }], onChange: () => {} }),
        }));
        const trigger = document.querySelector<HTMLButtonElement>('[role="combobox"]')!;
        act(() => trigger.click());
        expect(pressBack()).toBe(true);
        expect(trigger.getAttribute('aria-expanded')).toBe('false');
        expect(confirmed).not.toHaveBeenCalled();
        expect(pressBack()).toBe(true);
        expect(confirmed).toHaveBeenCalledOnce();
    });
});
