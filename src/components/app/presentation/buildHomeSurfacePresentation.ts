// src/components/app/presentation/buildHomeSurfacePresentation.ts

type BuildHomeSurfacePresentationInput = {
    currentView: string;
    isSettingsModalOpen: boolean;
    isPanelOpen: boolean;
};

// Derives independent mount and visibility state for the Home surface.
// 三个值各管一件事：
// - shouldKeepHomeMounted：首页外壳挂着（为假 350ms 后 Home 返回 null，surface / stage 一起卸载）；
// - shouldRevealHomeSurface：首页层看得见（visibility / 整层 opacity）；
// - shouldShowHomeSurface：首页可交互（isInteractive、pointer-events）。
// 设置弹窗盖在首页上时（2026-10-09，用户要求）：首页照常显示在半透明遮罩下面、只是不可交互——资料库原地留着，
// 关掉设置时不用重新载入首页数据。
export const buildHomeSurfacePresentation = ({
    currentView,
    isSettingsModalOpen,
    isPanelOpen,
}: BuildHomeSurfacePresentationInput) => {
    // 首页只在当前视图保留；设置遮罩继续显示首页，但阻止输入。
    const shouldKeepHomeMounted = currentView === 'home';
    const shouldShowHomeSurface = currentView === 'home' && !isSettingsModalOpen && !isPanelOpen;
    // 设置弹窗盖着首页时仍显示背景中的首页，但不接收输入。

    const shouldRevealHomeSurface = currentView === 'home' && !isPanelOpen;

    return {
        shouldKeepHomeMounted,
        shouldShowHomeSurface,
        shouldRevealHomeSurface,
    };
};
