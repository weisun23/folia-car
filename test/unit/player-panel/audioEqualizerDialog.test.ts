// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Stores read localStorage at import time; see foliumUiRegistries.test.ts.
const storage = vi.hoisted(() => {
    const items = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: {
            getItem: (key: string) => items.get(key) ?? null,
            setItem: (key: string, value: string) => { items.set(key, String(value)); },
            removeItem: (key: string) => { items.delete(key); },
            clear: () => items.clear(),
            key: (index: number) => Array.from(items.keys())[index] ?? null,
            get length() { return items.size; },
        },
    });
    return items;
});

// The sheet is drawn in a layer of the app shell; here it is only its header actions and its content, in place.
vi.mock('@/components/shared/Sheet', () => ({
    default: ({ headerActions, children }: { headerActions?: React.ReactNode; children?: React.ReactNode }) => (
        React.createElement('div', null, headerActions, children)
    ),
}));

import AudioEqualizerDialog from '@/components/panelTab/AudioEqualizerDialog';
import { useAudioSettingsStore } from '@/stores/useAudioSettingsStore';
import { AUDIO_EQUALIZER_STORAGE_KEY, resolveAudioEqualizerSettings, type AudioEqualizerSettings } from '@/utils/audioEqualizer';
import { normalizeAudioEffects } from '@/utils/audioEffects';

// test/unit/player-panel/audioEqualizerDialog.test.ts
// 普通音效编辑、零改动提交和StrictMode卸载/重挂载的回归。

const initial = useAudioSettingsStore.getState();
const store = () => useAudioSettingsStore.getState();

const ownSound = (): AudioEqualizerSettings => resolveAudioEqualizerSettings({
    enabled: true,
    preset: 'custom1',
    gains: [2, 2, 1, 0, 0, 0, 0, 1, 2, 2],
    effects: normalizeAudioEffects({ width: 1.2 }),
    customSlots: [
        { gains: [2, 2, 1, 0, 0, 0, 0, 1, 2, 2], effects: normalizeAudioEffects({ width: 1.2 }) },
        { gains: [-3, -3, 0, 0, 0, 0, 0, 0, -3, -3], effects: normalizeAudioEffects({ space: 0.3 }) },
    ],
});

const flush = () => new Promise<void>((resolve) => { queueMicrotask(resolve); });

describe('the audio effects window', () => {
    let root: Root;
    let place: HTMLElement;
    const draw = (element: React.ReactElement = React.createElement(AudioEqualizerDialog, { isDaylight: false })) => {
        act(() => root.render(element));
    };
    const sliders = () => Array.from(place.querySelectorAll<HTMLElement>('[role="slider"]'));
    const press = (element: Element) => act(() => {
        element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    beforeEach(() => {
        (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
        useAudioSettingsStore.setState(initial, true);
        storage.clear();
        useAudioSettingsStore.setState({ audioEqualizerSettings: ownSound() });
        storage.set(AUDIO_EQUALIZER_STORAGE_KEY, JSON.stringify(ownSound()));
        store().openAudioEqualizer();
        place = document.body.appendChild(document.createElement('div'));
        root = createRoot(place);
    });

    afterEach(() => {
        act(() => root.unmount());
        place.remove();
    });

    it('没有编辑推子或效果参数时不重复写入', () => {
        draw();
        const all = sliders();
        const settingsBytes = storage.get(AUDIO_EQUALIZER_STORAGE_KEY);

        // Tabbing through a slider, and a press on its thumb that does not move it: each lets go of nothing.
        for (const slider of [all[0], all[10]]) {
            act(() => {
                slider.dispatchEvent(new KeyboardEvent('keyup', { key: 'Tab', bubbles: true }));
                slider.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
                slider.dispatchEvent(new Event('lostpointercapture', { bubbles: true }));
            });
        }
        expect(storage.get(AUDIO_EQUALIZER_STORAGE_KEY)).toBe(settingsBytes);
    });

    it('键盘编辑用户音效后保存到当前自定义槽位', () => {
        draw();
        const fader = sliders()[0];

        act(() => {
            fader.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
            fader.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowUp', bubbles: true }));
        });

        expect(store().audioEqualizerSettings.gains[0]).toBe(ownSound().gains[0] + 1);
        expect(store().audioEqualizerSettings.preset).toBe('custom1');
    });

    it('开关只改变启用状态并保留音效参数', () => {
        draw();
        press(place.querySelector('[role="switch"]')!);
        expect(store().audioEqualizerSettings).toEqual({ ...ownSound(), enabled: false });
    });

    it('普通音效的推子保持可编辑', () => {
        draw();
        sliders().forEach((slider) => expect(slider.closest('[inert]')).toBeNull());
    });

    it('closes the open flag a microtask after it goes away', async () => {
        draw();
        expect(store().isAudioEqualizerOpen).toBe(true);
        act(() => root.unmount());
        root = createRoot(place);
        expect(store().isAudioEqualizerOpen).toBe(true);
        await flush();
        expect(store().isAudioEqualizerOpen).toBe(false);
    });

    it('stays open through StrictMode\'s trial unmount', async () => {
        draw(React.createElement(React.StrictMode, null, React.createElement(AudioEqualizerDialog, { isDaylight: false })));
        await flush();
        await flush();
        expect(store().isAudioEqualizerOpen).toBe(true);
    });
});
