// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

// store在导入时读取存储，因此先安装隔离的localStorage。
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

import i18n from '@/i18n/config';
import { handleSetVolume, useAudioSettingsStore } from '@/stores/useAudioSettingsStore';
import { useStatusMessageStore } from '@/stores/useStatusMessageStore';

// test/unit/stores/audioSettingsSetters.test.ts
// 静音与循环的setter和toggle共用持久化入口；相同值不重复写入。
// The toggles delegate to their setters: one place
// persists and toasts, the value already in effect writes nothing and toasts
// nothing, and the toggles behave exactly as before.

const initialAudio = useAudioSettingsStore.getState();

beforeEach(() => {
    useAudioSettingsStore.setState(initialAudio, true);
    useStatusMessageStore.setState({ message: null });
    storage.clear();
});

describe('已移除模组的存储兼容', () => {
    it('应用普通音效时保留原有模组曲线数据', () => {
        storage.set('folia_audio_equalizer_mod_curve', '旧版本保存的内容');
        useAudioSettingsStore.getState().handleApplyAudioSoundPreset('bass');
        expect(useAudioSettingsStore.getState().audioEqualizerSettings.preset).toBe('bass');
        expect(storage.get('folia_audio_equalizer_mod_curve')).toBe('旧版本保存的内容');
    });
});

describe('handleSetMuted', () => {
    it('sets and persists the mute switch, leaving the volume alone', () => {
        useAudioSettingsStore.setState({ volume: 0.5, isMuted: false });
        useAudioSettingsStore.getState().handleSetMuted(true);
        expect(useAudioSettingsStore.getState()).toMatchObject({ isMuted: true, volume: 0.5 });
        expect(storage.get('player_is_muted')).toBe('true');
    });

    it('writes nothing for the value already in effect', () => {
        useAudioSettingsStore.setState({ isMuted: true });
        useAudioSettingsStore.getState().handleSetMuted(true);
        expect(storage.has('player_is_muted')).toBe(false);
    });

    it('backs the toggle, which still flips and persists', () => {
        useAudioSettingsStore.setState({ isMuted: false });
        useAudioSettingsStore.getState().handleToggleMute();
        expect(useAudioSettingsStore.getState().isMuted).toBe(true);
        expect(storage.get('player_is_muted')).toBe('true');
        useAudioSettingsStore.getState().handleToggleMute();
        expect(useAudioSettingsStore.getState().isMuted).toBe(false);
        expect(storage.get('player_is_muted')).toBe('false');
    });
});

describe('handleSetVolume', () => {
    it('静音时拖动到正音量，同步保存新音量和解除静音的状态', () => {
        useAudioSettingsStore.setState({ volume: 1, isMuted: true });
        handleSetVolume(0.6);
        expect(useAudioSettingsStore.getState()).toMatchObject({ volume: 0.6, isMuted: false });
        expect(storage.get('player_volume')).toBe('0.6');
        expect(storage.get('player_is_muted')).toBe('false');
    });

    it.each([[true, 0], [false, 0], [false, 0.8]] as const)('原静音状态 %s，调到 %s 不改写静音开关', (isMuted, volume) => {
        useAudioSettingsStore.setState({ isMuted });
        handleSetVolume(volume);
        expect(useAudioSettingsStore.getState()).toMatchObject({ volume, isMuted });
        expect(storage.get('player_volume')).toBe(String(volume));
        expect(storage.has('player_is_muted')).toBe(false);
    });

    it('重新启动读取正音量时保留已保存的静音选择', async () => {
        storage.set('player_volume', '0.7');
        storage.set('player_is_muted', 'true');
        vi.resetModules();
        const { useAudioSettingsStore: restored } = await import('@/stores/useAudioSettingsStore');
        expect(restored.getState()).toMatchObject({ volume: 0.7, isMuted: true });
        expect(storage.get('player_is_muted')).toBe('true');
    });
});

describe('handleSetLoopMode', () => {
    it('sets, persists and toasts the new mode', () => {
        useAudioSettingsStore.setState({ loopMode: 'off' });
        useAudioSettingsStore.getState().handleSetLoopMode('one');
        expect(useAudioSettingsStore.getState().loopMode).toBe('one');
        expect(storage.get('player_loop_mode')).toBe('one');
        expect(useStatusMessageStore.getState().message).toMatchObject({
            type: 'success',
            text: i18n.t('player.loopOne'),
            nonce: expect.any(Number),
        });
    });

    it('writes and toasts nothing for the mode already in effect', () => {
        useAudioSettingsStore.setState({ loopMode: 'all' });
        useAudioSettingsStore.getState().handleSetLoopMode('all');
        expect(storage.has('player_loop_mode')).toBe(false);
        expect(useStatusMessageStore.getState().message).toBeNull();
    });

    it('backs the toggle, which still cycles off, all, one and toasts each step', () => {
        useAudioSettingsStore.setState({ loopMode: 'off' });
        const seen: [string, string | undefined][] = [];
        for (let press = 0; press < 3; press += 1) {
            useAudioSettingsStore.getState().handleToggleLoopMode();
            seen.push([useAudioSettingsStore.getState().loopMode, useStatusMessageStore.getState().message?.text]);
        }
        expect(seen).toEqual([
            ['all', i18n.t('player.loopAll')],
            ['one', i18n.t('player.loopOne')],
            ['off', i18n.t('player.loopOff')],
        ]);
        expect(storage.get('player_loop_mode')).toBe('off');
    });
});
