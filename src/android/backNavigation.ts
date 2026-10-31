import { APP_HISTORY_SESSION } from '../hooks/navigationHistoryJournal';
import { closeLoginWindow, useLoginWindowStore } from '../components/login/loginWindowStore';
import { useAddToPlaylistStore } from '../stores/useAddToPlaylistStore';
import { useAudioSettingsStore } from '../stores/useAudioSettingsStore';
import { useThemeQuickEditorStore } from '../stores/useThemeQuickEditorStore';
import { useSettingsModalStore } from '../stores/useSettingsModalStore';
import { useAppViewStore } from '../stores/useAppViewStore';
import { closeTopSheetFromAndroidBack } from '../components/shared/Sheet';

// 原生返回只消费一个现有浮层或本次页面会话的一层历史；根页面交回原生保留 WebView 并退后台。
type AndroidBackHandlers = {
    /** 由 App 复用命令菜单的现有关闭动作；未打开时返回 false。 */
    closeCommandPalette?: () => boolean;
    /** App局部弹窗只关闭最上层一个，再继续考虑设置或播放面板。 */
    closeAppOverlay?: () => boolean;
    /** 必须复用 closeSearchView，使搜索的退出和历史维护保持一致。 */
    closeSearch?: () => boolean;
};

declare global {
    interface Window {
        /** MainActivity 通过 evaluateJavascript 读取消费结果，无额外插件或事件广播。 */
        __foliaCarHandleBack?: () => boolean;
        /** 设置窗口公开自己的局部子层关闭动作；没有子层时返回false。 */
        __foliaCarCloseSettingsSubview?: () => boolean;
        /** 当前原生下拉或颜色层的关闭入口；没有可关层时返回 false。 */
        __foliaCarClosePopup?: () => boolean;
    }
}

let disposeCurrentInstallation: (() => void) | undefined;
let pendingHistoryState: unknown;

/** 安装 Android 返回入口，App 可在挂载后补入局部浮层动作；重复安装会替换旧入口。 */
export function installAndroidBackNavigation(handlers: AndroidBackHandlers = {}): () => void {
    disposeCurrentInstallation?.();
    const finishHistoryBack = () => { pendingHistoryState = undefined; };
    const handleBack = (): boolean => {
        if (window.__foliaCarClosePopup?.()) {
            console.info('[AndroidNavigation] 系统返回关闭顶层弹出控件');
            return true;
        }
        if (closeTopSheetFromAndroidBack()) {
            console.info('[AndroidNavigation] 系统返回由顶层对话框处理');
            return true;
        }
        // 添加歌单、均衡器和主题编辑使用上层 Sheet，不能连同背后的播放面板一起退出。
        const playlist = useAddToPlaylistStore.getState();
        const audio = useAudioSettingsStore.getState();
        const theme = useThemeQuickEditorStore.getState();
        const settings = useSettingsModalStore.getState();
        const appView = useAppViewStore.getState();
        let closedOverlay: string | undefined;
        if (playlist.isOpen) { playlist.close(); closedOverlay = 'playlist'; }
        else if (audio.isAudioEqualizerOpen) { audio.closeAudioEqualizer(); closedOverlay = 'equalizer'; }
        else if (theme.isOpen) { theme.closeEditor(); closedOverlay = 'theme'; }
        else if (useLoginWindowStore.getState().isOpen) { closeLoginWindow(); closedOverlay = 'login'; }
        else if (handlers.closeCommandPalette?.()) closedOverlay = 'command';
        else if (handlers.closeAppOverlay?.()) closedOverlay = 'app-local';
        else if (settings.settingsModalState.isOpen) {
            if (window.__foliaCarCloseSettingsSubview?.()) closedOverlay = 'settings-subview';
            else { settings.closeSettings(); closedOverlay = 'settings'; }
        }
        else if (appView.isPanelOpen) { appView.setIsPanelOpen(false); closedOverlay = 'player-panel'; }
        if (closedOverlay) {
            console.info('[AndroidNavigation] 系统返回关闭浮层', { overlay: closedOverlay });
            return true;
        }
        if (document.documentElement.dataset.carGalleryFullscreen === 'true') {
            const exitFullscreen = document.querySelector<HTMLButtonElement>('button[data-car-exit-fullscreen]');
            if (exitFullscreen) {
                exitFullscreen.click();
                console.info('[AndroidNavigation] 系统返回退出图库铺满');
                return true;
            }
        }
        if (handlers.closeSearch?.()) {
            console.info('[AndroidNavigation] 系统返回退出搜索');
            return true;
        }
        const state = window.history.state;
        if (state?.appHistorySession !== APP_HISTORY_SESSION || !Number.isInteger(state.appHistoryIndex) || state.appHistoryIndex <= 0) return false;
        // popstate 异步到达前重复按返回仍消费事件，避免按旧 index 连续跨层。
        if (pendingHistoryState === state) return true;
        pendingHistoryState = state;
        console.info('[AndroidNavigation] 系统返回应用历史', { index: state.appHistoryIndex });
        window.history.back();
        return true;
    };
    window.__foliaCarHandleBack = handleBack;
    window.addEventListener('popstate', finishHistoryBack);
    const dispose = () => {
        window.removeEventListener('popstate', finishHistoryBack);
        if (window.__foliaCarHandleBack === handleBack) delete window.__foliaCarHandleBack;
        if (disposeCurrentInstallation === dispose) disposeCurrentInstallation = undefined;
    };
    disposeCurrentInstallation = dispose;
    return dispose;
}
