import React, { useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import type { Theme } from '../../types';
import { SettingsKitThemeContext } from '../modal/settings/kit/kitTheme';
import { SheetLayerContext } from '../shared/Sheet';
import TitlebarDragZone from '../TitlebarDragZone';
import WindowControls from '../WindowControls';
import { usePlayerOverlayRoot, usePlayerOverlayReservation } from '../../hooks/usePlayerOverlayLayout';
import { usePlayerChromeSettingsStore } from '../../stores/usePlayerChromeSettingsStore';
import type { FoliumLayoutRect } from '../../mods/folium/contract';

// Shared shell for the app container, Electron titlebar, and mounted audio node.
type AppShellProps = {
    appStyle: React.CSSProperties;
    isElectronWindow: boolean;
    hideFullscreenButton: boolean;
    usesCustomWindowChrome: boolean;

    isPlayerView: boolean;
    isTitlebarRevealed: boolean;
    alwaysShowMainWindowTitlebar: boolean;
    isDaylight: boolean;
    theme: Theme;
    audioElement: React.ReactNode;
    children: React.ReactNode;
};

const TITLEBAR_REVEAL_HEIGHT = 56;
const titlebarRevealArea = (bounds: FoliumLayoutRect): FoliumLayoutRect => ({
    left: bounds.left, top: bounds.top, width: bounds.width, height: TITLEBAR_REVEAL_HEIGHT,
});

const AppShell: React.FC<AppShellProps> = ({
    appStyle,
    isElectronWindow,
    hideFullscreenButton,
    usesCustomWindowChrome,

    isPlayerView,
    isTitlebarRevealed,
    alwaysShowMainWindowTitlebar,
    isDaylight,
    theme,
    audioElement,
    children,
}) => {
    const layoutRootRef = useRef<HTMLDivElement>(null);
    usePlayerOverlayRoot(layoutRootRef, isPlayerView, { top: usesCustomWindowChrome ? TITLEBAR_REVEAL_HEIGHT : 0, right: 0, bottom: 0, left: 0 });
    usePlayerOverlayReservation('window-titlebar-reveal', 'window', titlebarRevealArea, usesCustomWindowChrome);
    // Light or dark and the theme, for the shared parts that colour themselves wherever they open (a dialog's sheet).
    const kitTheme = useMemo(() => ({ isDaylight, theme }), [isDaylight, theme]);
    const [sheetLayer, setSheetLayer] = useState<HTMLDivElement | null>(null);
    const playerHeaderBlur = usePlayerChromeSettingsStore(state => state.playerHeaderBlur);

    const areTitlebarControlsVisible = isTitlebarRevealed || alwaysShowMainWindowTitlebar;
    // 播放页顶栏模糊背景：浅色主题压在深色画面上时，标题栏按钮看不清，开了就给播放页也垫上主页那层磨砂底。
    // 跟着按钮一起出现（悬停顶部或「始终显示标题栏控制按钮」），点击穿透时按钮都藏了，底也不画。
    const showsPlayerHeaderBlur = isPlayerView && playerHeaderBlur;
    const shouldRenderTitlebarBackdrop = !isPlayerView || showsPlayerHeaderBlur;
    const isTitlebarBackdropVisible = isTitlebarRevealed || (showsPlayerHeaderBlur && alwaysShowMainWindowTitlebar);
    // 开了顶栏模糊时用更实的一层：0.18 的白在深色画面上只会混成深灰，浅色主题的深色按钮照样看不清，
    // 得把底色抬到接近浅色主题的底；深色主题同理压暗。
    const titlebarBackdropClassName = showsPlayerHeaderBlur
        ? `absolute inset-0 backdrop-blur-md border-b ${
            isDaylight
                ? 'bg-white/65 border-black/5 shadow-[0_8px_28px_rgba(0,0,0,0.06)]'
                : 'bg-black/40 border-white/10 shadow-[0_8px_28px_rgba(0,0,0,0.20)]'
        }`
        : `absolute inset-0 backdrop-blur-sm ${
            isDaylight
                ? isPlayerView
                    ? 'bg-white/[0.18] border-b border-white/25 shadow-[0_8px_28px_rgba(0,0,0,0.06)]'
                    : 'bg-white/[0.12] border-b border-white/15'
                : isPlayerView
                    ? 'bg-black/[0.18] border-b border-white/10 shadow-[0_8px_28px_rgba(0,0,0,0.20)]'
                    : ''
        }`;

    return (
        <div
            ref={layoutRootRef}
            className="fixed inset-0 w-full h-full flex flex-col overflow-hidden font-sans transition-colors duration-500"
            style={appStyle}
        >
            {usesCustomWindowChrome && (
                <div className="absolute top-0 left-0 right-0 z-[9999] h-8 pointer-events-none">
                    {shouldRenderTitlebarBackdrop && (
                        <motion.div
                            initial={false}
                            animate={{
                                opacity: isTitlebarBackdropVisible ? 1 : 0,
                            }}
                            transition={{ duration: 0.18, ease: 'easeOut' }}
                            className={titlebarBackdropClassName}
                        />
                    )}
                    <div className="relative h-full">
                        <TitlebarDragZone active={usesCustomWindowChrome} />
                        <div className="pointer-events-auto absolute top-0 right-0 z-10 h-full">
                            <WindowControls
                                revealed={areTitlebarControlsVisible}
                                isDaylight={isDaylight}
                                hideFullscreenButton={hideFullscreenButton}
                            />
                        </div>
                    </div>
                </div>
            )}

            {audioElement}
            <SettingsKitThemeContext.Provider value={kitTheme}>
                <SheetLayerContext.Provider value={sheetLayer}>
                    {children}
                </SheetLayerContext.Provider>
            </SettingsKitThemeContext.Provider>
            {/* Dialogs are drawn here: after every page and window of the app, inside its colour variables. */}
            <div ref={setSheetLayer} />
        </div>
    );
};

export default AppShell;
