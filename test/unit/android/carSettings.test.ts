import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { create } from 'zustand';

// 车机偏好以原生持久化为准，续播仍使用官方音频设置，不另存一个前端开关。
const native = vi.hoisted(() => ({
    android: true,
    getPreferences: vi.fn(),
    setPreferences: vi.fn(),
    getCacheInfo: vi.fn(),
    getDeviceInfo: vi.fn(),
    clearCache: vi.fn(),
}));

vi.mock('../../../src/android/nativeBridge', () => ({ isAndroidCar: () => native.android, FoliaCar: native }));
vi.mock('../../../src/stores/useAudioSettingsStore', () => ({
    useAudioSettingsStore: create<{ autoPlayOnLaunch: boolean; handleToggleAutoPlayOnLaunch: (enabled: boolean) => void }>(set => ({
        autoPlayOnLaunch: true,
        handleToggleAutoPlayOnLaunch: enabled => set({ autoPlayOnLaunch: enabled }),
    })),
}));

describe('Android car preferences', () => {
    beforeEach(() => {
        vi.resetModules();
        vi.resetAllMocks();
        native.android = true;
        native.getPreferences.mockResolvedValue({ autoStart: false, showOnStart: false, autoResume: false });
        native.setPreferences.mockImplementation(async patch => ({ autoStart: false, showOnStart: false, autoResume: false, ...patch }));
    });

    afterEach(async () => {
        const { useCarSettingsStore } = await import('../../../src/stores/useCarSettingsStore');
        useCarSettingsStore.getState().dispose();
        vi.unstubAllGlobals();
    });

    it('车机启动恢复缩放，切换档位立即持久化，限制无效档位且可恢复系统字号', async () => {
        const style = { fontSize: '' };
        const setItem = vi.fn();
        vi.stubGlobal('document', { documentElement: { style } });
        vi.stubGlobal('window', {});
        vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'car_ui_scale' ? '110' : null, setItem });
        const { useCarSettingsStore } = await import('../../../src/stores/useCarSettingsStore');
        const settings = useCarSettingsStore.getState();
        await settings.initialize();
        expect(style.fontSize).toBe('110%');
        settings.setUiScale(85);
        expect(setItem).not.toHaveBeenCalled();
        settings.setUiScale(120);
        expect(style.fontSize).toBe('120%');
        expect(setItem).toHaveBeenLastCalledWith('car_ui_scale', '120');
        settings.setUiScale(100);
        expect(style.fontSize).toBe('');
        expect(useCarSettingsStore.getState().uiScale).toBe(100);
    });

    it('restores native autoplay before initialization resolves and initializes only once', async () => {
        const { useCarSettingsStore } = await import('../../../src/stores/useCarSettingsStore');
        const { useAudioSettingsStore } = await import('../../../src/stores/useAudioSettingsStore');
        await Promise.all([useCarSettingsStore.getState().initialize(), useCarSettingsStore.getState().initialize()]);
        expect(native.getPreferences).toHaveBeenCalledTimes(1);
        expect(useAudioSettingsStore.getState().autoPlayOnLaunch).toBe(false);
        expect(native.setPreferences).not.toHaveBeenCalled();
        useCarSettingsStore.getState().dispose();
    });

    it('persists changes from the existing audio autoplay action to native preferences', async () => {
        native.getPreferences.mockResolvedValue({ autoStart: true, showOnStart: false, autoResume: true });
        const { useCarSettingsStore } = await import('../../../src/stores/useCarSettingsStore');
        const { useAudioSettingsStore } = await import('../../../src/stores/useAudioSettingsStore');
        await useCarSettingsStore.getState().initialize();
        expect(useAudioSettingsStore.getState().autoPlayOnLaunch).toBe(true);
        useAudioSettingsStore.getState().handleToggleAutoPlayOnLaunch(false);
        await vi.waitFor(() => expect(native.setPreferences).toHaveBeenCalledWith({ autoResume: false }));
        useCarSettingsStore.getState().dispose();
    });

    it('does not install a native subscription or read preferences on the web', async () => {
        native.android = false;
        const { useCarSettingsStore } = await import('../../../src/stores/useCarSettingsStore');
        const { useAudioSettingsStore } = await import('../../../src/stores/useAudioSettingsStore');
        await useCarSettingsStore.getState().initialize();
        useAudioSettingsStore.getState().handleToggleAutoPlayOnLaunch(false);
        expect(native.getPreferences).not.toHaveBeenCalled();
        expect(native.setPreferences).not.toHaveBeenCalled();
    });

    it('restores the confirmed autoplay value if a native save fails', async () => {
        native.setPreferences.mockRejectedValue(new Error('preferences unavailable'));
        const { useCarSettingsStore } = await import('../../../src/stores/useCarSettingsStore');
        const { useAudioSettingsStore } = await import('../../../src/stores/useAudioSettingsStore');
        await useCarSettingsStore.getState().initialize();
        useAudioSettingsStore.getState().handleToggleAutoPlayOnLaunch(true);
        await vi.waitFor(() => expect(useCarSettingsStore.getState().errors.preferences).toBe(true));
        expect(useAudioSettingsStore.getState().autoPlayOnLaunch).toBe(false);
        expect(native.setPreferences).toHaveBeenCalledTimes(1);
        useCarSettingsStore.getState().dispose();
    });

    it('starts paused when preferences cannot be read and lets a later refresh restore them', async () => {
        native.getPreferences.mockRejectedValueOnce(new Error('preferences unavailable'));
        const { useCarSettingsStore } = await import('../../../src/stores/useCarSettingsStore');
        const { useAudioSettingsStore } = await import('../../../src/stores/useAudioSettingsStore');
        await useCarSettingsStore.getState().initialize();
        expect(useAudioSettingsStore.getState().autoPlayOnLaunch).toBe(false);
        expect(useCarSettingsStore.getState().preferences).toBeNull();
        expect(useCarSettingsStore.getState().errors.preferences).toBe(true);
        await useCarSettingsStore.getState().initialize();
        expect(useCarSettingsStore.getState().errors.preferences).toBe(false);
        expect(useCarSettingsStore.getState().preferences).toEqual({ autoStart: false, showOnStart: false });
        useCarSettingsStore.getState().dispose();
    });

    it('reports device and cache errors without substituting made-up readings', async () => {
        native.getCacheInfo.mockRejectedValue(new Error('cache unavailable'));
        native.getDeviceInfo.mockRejectedValue(new Error('device unavailable'));
        const { useCarSettingsStore } = await import('../../../src/stores/useCarSettingsStore');
        await useCarSettingsStore.getState().refreshInfo();
        expect(useCarSettingsStore.getState().cacheInfo).toBeNull();
        expect(useCarSettingsStore.getState().deviceInfo).toBeNull();
        expect(useCarSettingsStore.getState().errors).toMatchObject({ cache: true, device: true });
        useCarSettingsStore.getState().dispose();
    });

    it('keeps the existing autoplay command synchronized after an initial read failure', async () => {
        native.getPreferences.mockRejectedValueOnce(new Error('temporarily unavailable'));
        const { useCarSettingsStore } = await import('../../../src/stores/useCarSettingsStore');
        const { useAudioSettingsStore } = await import('../../../src/stores/useAudioSettingsStore');
        await useCarSettingsStore.getState().initialize();
        useAudioSettingsStore.getState().handleToggleAutoPlayOnLaunch(true);
        await vi.waitFor(() => expect(native.setPreferences).toHaveBeenCalledWith({ autoResume: true }));
        expect(useCarSettingsStore.getState().errors.preferences).toBe(false);
        useCarSettingsStore.getState().dispose();
    });

    it('does not roll back a newer true-false-true intent when the first delayed save fails', async () => {
        let rejectFirst!: (error: Error) => void;
        const firstSave = new Promise<never>((_resolve, reject) => { rejectFirst = reject; });
        let savedAutoResume = false;
        native.setPreferences.mockImplementation(async patch => {
            savedAutoResume = patch.autoResume;
            return { autoStart: false, showOnStart: false, autoResume: savedAutoResume };
        }).mockImplementationOnce(() => firstSave);
        const { useCarSettingsStore } = await import('../../../src/stores/useCarSettingsStore');
        const { useAudioSettingsStore } = await import('../../../src/stores/useAudioSettingsStore');
        await useCarSettingsStore.getState().initialize();
        const toggle = useAudioSettingsStore.getState().handleToggleAutoPlayOnLaunch;
        toggle(true);
        await vi.waitFor(() => expect(native.setPreferences).toHaveBeenCalledTimes(1));
        toggle(false);
        toggle(true);
        rejectFirst(new Error('first save failed after newer intents were queued'));
        await vi.waitFor(() => expect(useCarSettingsStore.getState().saving).toBe(false));
        expect(native.setPreferences.mock.calls.map(([patch]) => patch.autoResume)).toEqual([true, false, true]);
        expect(savedAutoResume).toBe(true);
        expect(useAudioSettingsStore.getState().autoPlayOnLaunch).toBe(true);
        expect(useCarSettingsStore.getState().errors.preferences).toBe(false);
        useCarSettingsStore.getState().dispose();
    });

    it('does not overwrite an unsaved newer intent when an older save succeeds', async () => {
        type Preferences = { autoStart: boolean; showOnStart: boolean; autoResume: boolean };
        let resolveFirst!: (preferences: Preferences) => void;
        let resolveSecond!: (preferences: Preferences) => void;
        const firstSave = new Promise<Preferences>(resolve => { resolveFirst = resolve; });
        const secondSave = new Promise<Preferences>(resolve => { resolveSecond = resolve; });
        native.setPreferences.mockImplementationOnce(() => firstSave).mockImplementationOnce(() => secondSave);
        const { useCarSettingsStore } = await import('../../../src/stores/useCarSettingsStore');
        const { useAudioSettingsStore } = await import('../../../src/stores/useAudioSettingsStore');
        await useCarSettingsStore.getState().initialize();
        const toggle = useAudioSettingsStore.getState().handleToggleAutoPlayOnLaunch;
        toggle(true);
        await vi.waitFor(() => expect(native.setPreferences).toHaveBeenCalledTimes(1));
        toggle(false);
        resolveFirst({ autoStart: false, showOnStart: false, autoResume: true });
        await vi.waitFor(() => expect(native.setPreferences).toHaveBeenCalledTimes(2));
        expect(useCarSettingsStore.getState().saving).toBe(true);
        expect(useAudioSettingsStore.getState().autoPlayOnLaunch).toBe(false);
        resolveSecond({ autoStart: false, showOnStart: false, autoResume: false });
        await vi.waitFor(() => expect(useCarSettingsStore.getState().saving).toBe(false));
        expect(useAudioSettingsStore.getState().autoPlayOnLaunch).toBe(false);
        useCarSettingsStore.getState().dispose();
    });
});
