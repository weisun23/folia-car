// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_HISTORY_SESSION } from '@/hooks/navigationHistoryJournal';
import { useAppViewStore } from '@/stores/useAppViewStore';
import { useSettingsModalStore } from '@/stores/useSettingsModalStore';
import { useLoginWindowStore, openLoginWindow } from '@/components/login/loginWindowStore';
import { useAddToPlaylistStore } from '@/stores/useAddToPlaylistStore';
import { useAudioSettingsStore } from '@/stores/useAudioSettingsStore';
import { useThemeQuickEditorStore } from '@/stores/useThemeQuickEditorStore';
import { installAndroidBackNavigation } from '@/android/backNavigation';

// 真正操作现有浮层 store 和浏览器历史，防止系统返回越过浮层或离开当前页面会话。
let dispose: (() => void) | undefined;
const pressBack = () => (window as Window & { __foliaCarHandleBack?: () => boolean }).__foliaCarHandleBack?.();

beforeEach(() => {
    useLoginWindowStore.setState({ isOpen: false });
    useSettingsModalStore.getState().closeSettings();
    useAppViewStore.getState().setIsPanelOpen(false);
    useAddToPlaylistStore.getState().close();
    useAudioSettingsStore.getState().closeAudioEqualizer();
    useThemeQuickEditorStore.getState().closeEditor();
    window.history.replaceState({ appHistoryIndex: 0, appHistorySession: APP_HISTORY_SESSION, view: 'home' }, '');
});
afterEach(() => {
    dispose?.();
    delete window.__foliaCarCloseSettingsSubview;
    delete document.documentElement.dataset.carGalleryFullscreen;
    document.body.replaceChildren();
    vi.restoreAllMocks();
});

describe('Android 系统返回', () => {
    it('先关闭设置内部一层子窗口，下一次才关闭外层设置', () => {
        useSettingsModalStore.getState().openSettings();
        let subviewOpen = true;
        window.__foliaCarCloseSettingsSubview = vi.fn(() => {
            if (!subviewOpen) return false;
            subviewOpen = false;
            return true;
        });
        const back = vi.spyOn(window.history, 'back');
        dispose = installAndroidBackNavigation();
        expect(pressBack()).toBe(true);
        expect(subviewOpen).toBe(false);
        expect(useSettingsModalStore.getState().settingsModalState.isOpen).toBe(true);
        expect(back).not.toHaveBeenCalled();
        expect(pressBack()).toBe(true);
        expect(useSettingsModalStore.getState().settingsModalState.isOpen).toBe(false);
    });

    it('App局部弹窗优先于外层设置和播放器，每次只消费一个关闭动作', () => {
        useSettingsModalStore.getState().openSettings();
        useAppViewStore.getState().setIsPanelOpen(true);
        const closeAppOverlay = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
        dispose = installAndroidBackNavigation({ closeAppOverlay });
        expect(pressBack()).toBe(true);
        expect(closeAppOverlay).toHaveBeenCalledOnce();
        expect(useSettingsModalStore.getState().settingsModalState.isOpen).toBe(true);
        expect(useAppViewStore.getState().isPanelOpen).toBe(true);
        expect(pressBack()).toBe(true);
        expect(useSettingsModalStore.getState().settingsModalState.isOpen).toBe(false);
        expect(useAppViewStore.getState().isPanelOpen).toBe(true);
    });

    it('浮层退出后先点专用按钮退图库铺满，再处理搜索和历史', () => {
        document.documentElement.dataset.carGalleryFullscreen = 'true';
        const exit = document.createElement('button');
        exit.dataset.carExitFullscreen = '';
        const exitFullscreen = vi.fn(() => { document.documentElement.dataset.carGalleryFullscreen = 'false'; });
        exit.addEventListener('click', exitFullscreen);
        document.body.append(exit);
        useSettingsModalStore.getState().openSettings();
        const closeSearch = vi.fn().mockReturnValue(true);
        const back = vi.spyOn(window.history, 'back');
        dispose = installAndroidBackNavigation({ closeSearch });
        expect(pressBack()).toBe(true);
        expect(exitFullscreen).not.toHaveBeenCalled();
        expect(pressBack()).toBe(true);
        expect(exitFullscreen).toHaveBeenCalledOnce();
        expect(closeSearch).not.toHaveBeenCalled();
        expect(back).not.toHaveBeenCalled();
        expect(pressBack()).toBe(true);
        expect(closeSearch).toHaveBeenCalledOnce();
    });

    it('先关闭登录窗口，下层设置和页面历史均保留', () => {
        useSettingsModalStore.getState().openSettings();
        openLoginWindow();
        const back = vi.spyOn(window.history, 'back');
        dispose = installAndroidBackNavigation();
        expect(pressBack()).toBe(true);
        expect(useLoginWindowStore.getState().isOpen).toBe(false);
        expect(useSettingsModalStore.getState().settingsModalState.isOpen).toBe(true);
        expect(back).not.toHaveBeenCalled();
    });

    it('逐次关闭命令、设置和播放器面板，然后才退出搜索', () => {
        let commandOpen = true;
        let searchOpen = true;
        useSettingsModalStore.getState().openSettings();
        useAppViewStore.getState().setIsPanelOpen(true);
        dispose = installAndroidBackNavigation({
            closeCommandPalette: () => { if (!commandOpen) return false; commandOpen = false; return true; },
            closeSearch: () => { if (!searchOpen) return false; searchOpen = false; return true; },
        });
        expect(pressBack()).toBe(true);
        expect(commandOpen).toBe(false);
        expect(useSettingsModalStore.getState().settingsModalState.isOpen).toBe(true);
        expect(pressBack()).toBe(true);
        expect(useSettingsModalStore.getState().settingsModalState.isOpen).toBe(false);
        expect(useAppViewStore.getState().isPanelOpen).toBe(true);
        expect(pressBack()).toBe(true);
        expect(useAppViewStore.getState().isPanelOpen).toBe(false);
        expect(searchOpen).toBe(true);
        expect(pressBack()).toBe(true);
        expect(searchOpen).toBe(false);
    });

    it.each(['playlist', 'equalizer', 'theme'] as const)('先关闭 %s 浮层，保留播放器面板', kind => {
        useAppViewStore.getState().setIsPanelOpen(true);
        if (kind === 'playlist') useAddToPlaylistStore.getState().open();
        if (kind === 'equalizer') useAudioSettingsStore.getState().openAudioEqualizer();
        if (kind === 'theme') useThemeQuickEditorStore.getState().openEditor('ai');
        dispose = installAndroidBackNavigation();
        expect(pressBack()).toBe(true);
        expect(useAddToPlaylistStore.getState().isOpen).toBe(false);
        expect(useAudioSettingsStore.getState().isAudioEqualizerOpen).toBe(false);
        expect(useThemeQuickEditorStore.getState().isOpen).toBe(false);
        expect(useAppViewStore.getState().isPanelOpen).toBe(true);
    });

    it.each([
        { appHistoryIndex: 0, appHistorySession: APP_HISTORY_SESSION },
        { appHistoryIndex: 2, appHistorySession: 'previous-page-session' },
        { appHistoryIndex: 2 },
        { appHistoryIndex: 1.5, appHistorySession: APP_HISTORY_SESSION },
        null,
    ])('根页面或外部历史返回 false，交还原生移到后台：%j', state => {
        window.history.replaceState(state, '');
        const back = vi.spyOn(window.history, 'back');
        dispose = installAndroidBackNavigation();
        expect(pressBack()).toBe(false);
        expect(back).not.toHaveBeenCalled();
    });

    it('只后退当前页面会话的一层，等待 popstate 时连按不多退', () => {
        window.history.replaceState({ appHistoryIndex: 2, appHistorySession: APP_HISTORY_SESSION, view: 'home' }, '');
        const back = vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
        dispose = installAndroidBackNavigation();
        expect(pressBack()).toBe(true);
        expect(pressBack()).toBe(true);
        expect(back).toHaveBeenCalledOnce();
        window.dispatchEvent(new PopStateEvent('popstate'));
        expect(pressBack()).toBe(true);
        expect(back).toHaveBeenCalledTimes(2);
    });

    it('浏览器真实历史后退停留在本次会话的上一层', async () => {
        window.history.pushState({ appHistoryIndex: 1, appHistorySession: APP_HISTORY_SESSION, view: 'home' }, '');
        window.history.pushState({ appHistoryIndex: 2, appHistorySession: APP_HISTORY_SESSION, view: 'player' }, '');
        dispose = installAndroidBackNavigation();
        expect(pressBack()).toBe(true);
        await vi.waitFor(() => expect(window.history.state).toMatchObject({ appHistoryIndex: 1, view: 'home' }));
    });

    it('App 更新局部动作并重新安装时，仍等待前一次历史后退落地', () => {
        window.history.replaceState({ appHistoryIndex: 2, appHistorySession: APP_HISTORY_SESSION, view: 'home' }, '');
        const back = vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
        dispose = installAndroidBackNavigation();
        expect(pressBack()).toBe(true);
        dispose = installAndroidBackNavigation({ closeCommandPalette: () => false });
        expect(pressBack()).toBe(true);
        expect(back).toHaveBeenCalledOnce();
    });

    it('清理旧安装不会删除新的页面处理器', () => {
        const oldDispose = installAndroidBackNavigation();
        dispose = installAndroidBackNavigation();
        oldDispose();
        expect(pressBack()).toBe(false);
        dispose();
        expect(pressBack()).toBeUndefined();
    });
});
