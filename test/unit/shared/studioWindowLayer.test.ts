// @vitest-environment jsdom
import React, { act } from 'react';
import { readFileSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import StudioWindow from '../../../src/components/shared/StudioWindow';
vi.mock('../../../src/android/nativeBridge', () => ({ isAndroidCar: () => true }));

// test/unit/shared/studioWindowLayer.test.ts
// The layer a work window draws over itself, and the keyboard: Escape closes the layer and not the
// window, also when the focus has fallen on the page's body, and when the layer goes the focus
// stays inside the window. Where this goes wrong nothing looks different; the next key does.

beforeAll(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    // jsdom lays nothing out: every control counts as one that is on screen.
    HTMLElement.prototype.getClientRects = () => [{}] as unknown as DOMRectList;
});

describe('the layer over a work window', () => {
    let host: HTMLElement;
    let root: Root;
    /** The owner of the window: it closes the window on Escape, as the settings window does. */
    const ownerHeard = vi.fn();
    const onWindowKey = (event: KeyboardEvent) => {
        if (event.key === 'Escape') ownerHeard();
    };

    beforeEach(() => {
        host = document.createElement('div');
        document.body.appendChild(host);
        root = createRoot(host);
        ownerHeard.mockClear();
        window.addEventListener('keydown', onWindowKey);
    });

    afterEach(async () => {
        window.removeEventListener('keydown', onWindowKey);
        await act(async () => root.unmount());
        host.remove();
        document.documentElement.removeAttribute('data-folia-car');
        document.head.querySelector('[data-studio-header-test]')?.remove();
    });

    const draw = (parts: { over?: React.ReactNode; onOverClose?: () => void; column?: React.ReactNode; slot?: React.ReactNode; actions?: React.ReactNode }) => act(async () => {
        root.render(React.createElement(StudioWindow, {
            title: 'A window',
            onBack: () => {},
            backLabel: 'Back',
            stage: React.createElement('div'),
            over: parts.over,
            onOverClose: parts.onOverClose,
            isDaylight: false,
            slot: parts.slot,
            actions: parts.actions,
            children: parts.column ?? React.createElement('button', { id: 'opener' }, 'open'),
        }));
    });
    const layer = React.createElement('div', null, React.createElement('button', { id: 'in-layer' }, 'a font'));
    const press = (target: EventTarget, key: string) => act(async () => {
        target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    });
    const frame = () => host.querySelector<HTMLElement>('[role="dialog"]');

    it('车机标题栏按内容增高，主题目标与保存重置动作可换行且仍可操作', async () => {
        const style = document.createElement('style');
        style.dataset.studioHeaderTest = 'true';
        style.textContent = readFileSync('src/android/car.css', 'utf8');
        document.head.append(style);
        document.documentElement.setAttribute('data-folia-car', 'true');
        const save = vi.fn();
        await draw({ slot: React.createElement('button', null, 'AI / Custom'),
            actions: React.createElement('button', { onClick: save }, 'Save and apply custom theme') });
        expect(getComputedStyle(frame()!).gridTemplateRows).toBe('auto minmax(0, 1fr)');
        const header = host.querySelector('header')!;
        expect(getComputedStyle(header).flexWrap).toBe('wrap');
        const actions = host.querySelector<HTMLElement>('[data-car-studio-actions]')!;
        expect(getComputedStyle(actions).flexWrap).toBe('wrap');
        expect(getComputedStyle(actions).maxWidth).toBe('100%');
        expect(host.querySelector('h2')?.getAttribute('aria-label')).toBe('A window');
        act(() => actions.querySelector('button')!.click());
        expect(save).toHaveBeenCalledOnce();
    });

    it('closes on Escape with the focus inside it, and the owner does not hear of the press', async () => {
        const onOverClose = vi.fn();
        await draw({ over: layer, onOverClose });
        const inLayer = host.querySelector<HTMLElement>('#in-layer');
        expect(document.activeElement).toBe(inLayer);
        await press(inLayer!, 'Escape');
        expect(onOverClose).toHaveBeenCalledTimes(1);
        expect(ownerHeard).not.toHaveBeenCalled();
    });

    it('closes on Escape with the focus on the body too', async () => {
        const onOverClose = vi.fn();
        await draw({ over: layer, onOverClose });
        (document.activeElement as HTMLElement).blur();
        expect(document.activeElement).toBe(document.body);
        await press(document.body, 'Escape');
        expect(onOverClose).toHaveBeenCalledTimes(1);
        expect(ownerHeard).not.toHaveBeenCalled();
    });
    it('原生返回先关闭字体等覆盖层，并在退出后恢复前一层入口', async () => {
        const previous = vi.fn(() => true);
        window.__foliaCarClosePopup = previous;
        const onOverClose = vi.fn();
        await draw({ over: layer, onOverClose });
        act(() => { expect(window.__foliaCarClosePopup?.()).toBe(true); });
        expect(onOverClose).toHaveBeenCalledTimes(1);
        expect(previous).not.toHaveBeenCalled();
        await draw({});
        expect(window.__foliaCarClosePopup).toBe(previous);
        delete window.__foliaCarClosePopup;
    });

    it('leaves Escape to the owner when no layer is open, and to a dialog opened over the window', async () => {
        const onOverClose = vi.fn();
        await draw({ onOverClose });
        await press(document.body, 'Escape');
        expect(ownerHeard).toHaveBeenCalledTimes(1);

        await draw({ over: layer, onOverClose });
        const dialog = document.createElement('button');
        document.body.appendChild(dialog);
        await press(dialog, 'Escape');
        dialog.remove();
        expect(onOverClose).not.toHaveBeenCalled();
        expect(ownerHeard).toHaveBeenCalledTimes(2);
    });

    it('gives the focus back to what opened it, and to the window\'s frame when that is gone', async () => {
        await draw({});
        const opener = host.querySelector<HTMLElement>('#opener')!;
        opener.focus();
        await draw({ over: layer, onOverClose: () => {} });
        expect(document.activeElement).toBe(host.querySelector('#in-layer'));
        await draw({});
        expect(document.activeElement).toBe(opener);

        // The control that opened the layer is taken away while the layer is open.
        await draw({ over: layer, onOverClose: () => {} });
        await draw({ over: layer, onOverClose: () => {}, column: React.createElement('span') });
        await draw({ column: React.createElement('span') });
        expect(document.activeElement).toBe(frame());
    });
});
