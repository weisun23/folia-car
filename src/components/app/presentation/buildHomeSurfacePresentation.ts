// src/components/app/presentation/buildHomeSurfacePresentation.ts

type BuildHomeSurfacePresentationInput = {
    currentView: string;
    isSettingsModalOpen: boolean;
    isPanelOpen: boolean;
    isAndroidCar?: boolean;
    isSearchOpen?: boolean;
};

// Derives independent mount and visibility state for the Home surface.
// 三个值各管一件事：
// - shouldKeepHomeMounted：首页外壳挂着（为假 350ms 后 Home 返回 null，surface / stage 一起卸载）；
// - shouldRevealHomeSurface：首页层看得见（visibility / 整层 opacity）；
// - shouldShowHomeSurface：首页可交互（isInteractive、pointer-events）。
// Web设置仍显示半透明遮罩下的首页；Android设置与播放页只隐藏绘制，保留当前资料库与浏览会话。
export const buildHomeSurfacePresentation = ({
    currentView,
    isSettingsModalOpen,
    isPanelOpen,
    isAndroidCar = false,
    isSearchOpen = false,
}: BuildHomeSurfacePresentationInput) => {
    // Android播放页会经系统返回回到当前列表：保留子树，避免卸载清理丢失目录会话并重新读取资源。
    const shouldKeepHomeMounted = currentView === 'home' || (isAndroidCar && currentView === 'player');
    // 车机搜索是实底页面；停止被盖住的墙与封面排队，但不丢失浏览会话。
    const coveredBySearch = isAndroidCar && isSearchOpen;
    const shouldShowHomeSurface = currentView === 'home' && !isSettingsModalOpen && !isPanelOpen && !coveredBySearch;
    const shouldRevealHomeSurface = currentView === 'home' && !isPanelOpen && !(isAndroidCar && isSettingsModalOpen) && !coveredBySearch;

    return {
        shouldKeepHomeMounted,
        shouldShowHomeSurface,
        shouldRevealHomeSurface,
    };
};
