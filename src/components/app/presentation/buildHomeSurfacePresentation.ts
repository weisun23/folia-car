// src/components/app/presentation/buildHomeSurfacePresentation.ts

type BuildHomeSurfacePresentationInput = {
    currentView: string;
    isSettingsModalOpen: boolean;
    isPanelOpen: boolean;
    isAndroidCar?: boolean;
};

// Derives independent mount and visibility state for the Home surface.
// 三个值各管一件事：
// - shouldKeepHomeMounted：首页外壳挂着（为假 350ms 后 Home 返回 null，surface / stage 一起卸载）；
// - shouldRevealHomeSurface：首页层看得见（visibility / 整层 opacity）；
// - shouldShowHomeSurface：首页可交互（isInteractive、pointer-events）。
// Web设置仍显示半透明遮罩下的首页；Android设置是完整页，只隐藏绘制，保留资料库与浏览会话。
export const buildHomeSurfacePresentation = ({
    currentView,
    isSettingsModalOpen,
    isPanelOpen,
    isAndroidCar = false,
}: BuildHomeSurfacePresentationInput) => {
    // 设置不触发首页卸载，否则会丢失浏览位置并重新请求资源。
    const shouldKeepHomeMounted = currentView === 'home';
    const shouldShowHomeSurface = currentView === 'home' && !isSettingsModalOpen && !isPanelOpen;
    const shouldRevealHomeSurface = currentView === 'home' && !isPanelOpen && !(isAndroidCar && isSettingsModalOpen);

    return {
        shouldKeepHomeMounted,
        shouldShowHomeSurface,
        shouldRevealHomeSurface,
    };
};
