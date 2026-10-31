import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_THEME } from '@/services/baseThemes';

const platform = vi.hoisted(() => ({ car: true }));
vi.mock('@/android/nativeBridge', () => ({ isAndroidCar: () => platform.car }));
vi.mock('react-i18next', async importOriginal => ({ ...await importOriginal<object>(), useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/components/modal/settings/kit', async importOriginal => ({
    ...await importOriginal<object>(),
    Popover: ({ children }: { children: React.ReactNode }) => React.createElement('div', null, children),
    PictureGrid: () => React.createElement('div', { 'data-local-mode-choices': true }),
    PictureChecks: () => React.createElement('div', { 'data-local-pool-choices': true }),
}));
vi.mock('@/components/panelTab/controls/ModeStepperRow', () => ({
    default: ({ caption, onOpenMore }: { caption: string; onOpenMore?: () => void }) => React.createElement('div', { 'data-mode-row': caption },
        onOpenMore ? React.createElement('button', { onClick: onOpenMore }, 'ui.moreSettings') : null),
}));
vi.mock('@/components/visualizer/preview/LyricPreviewContext', async importOriginal => ({
    ...await importOriginal<object>(), LyricPreviewProvider: ({ children }: { children: React.ReactNode }) => React.createElement('div', null, children),
}));
vi.mock('@/library/suites/grid/home/DesktopGrid3DSurface', () => ({ default: () => null }));
vi.mock('@/library/core/home/navidrome/useLibraryHomeNavidrome', () => ({
    useLibraryHomeNavidrome: () => ({ config: null, section: 'albums', sections: [], actions: [], isLoading: false }),
}));
vi.mock('@/library/core/home/useLibraryHomeSurfaceRegistration', () => ({ useLibraryHomeListRegistration: () => {} }));
vi.mock('@/components/modal/settings/kit/Tooltip', () => ({ Tooltip: ({ children }: { children: React.ReactNode }) => React.createElement('span', null, children) }));

import AppearanceSection from '@/components/panelTab/controls/AppearanceSection';
import QuickEffectPicker from '@/components/panelTab/QuickEffectPicker';
import RandomPoolPicker from '@/components/visualizer/random/RandomPoolPicker';
import NavidromeGrid3DView from '@/library/suites/grid/home/NavidromeGrid3DView';
import SongActions from '@/components/panelTab/shell/SongActions';

const renderAppearance = () => renderToStaticMarkup(React.createElement(AppearanceSection, {
    theme: DEFAULT_THEME, onThemeChange: vi.fn(), isDaylight: false, visualizerMode: 'classic',
    onVisualizerModeChange: vi.fn(), useCoverColorBg: false, onToggleCoverColorBg: vi.fn(),
}));

describe('设置入口收敛到车机主导航', () => {
    it('Native保留样式背景选择而不提供More settings入口，桌面继续提供', () => {
        platform.car = true;
        const nativeHtml = renderAppearance();
        expect(nativeHtml).toContain('data-mode-row="ui.animationMode"');
        expect(nativeHtml).toContain('data-mode-row="options.visualizerBackgroundMode"');
        expect(nativeHtml).not.toContain('ui.moreSettings');
        platform.car = false;
        expect(renderAppearance()).toContain('ui.moreSettings');
        platform.car = true;
    });

    it('模式和随机池选择器没有设置回调时不渲染空按钮', () => {
        const anchorRef = { current: null };
        const quick = renderToStaticMarkup(React.createElement(QuickEffectPicker, {
            anchorRef, open: true, onClose: vi.fn(), value: 'classic', options: [], picture: () => null,
            onChange: vi.fn(), label: '模式', moreLabel: '更多设置',
        }));
        expect(quick).toContain('data-local-mode-choices');
        expect(quick).not.toContain('更多设置');
        const pool = renderToStaticMarkup(React.createElement(RandomPoolPicker, { anchorRef, open: true, onClose: vi.fn(), moreLabel: '更多设置' }));
        expect(pool).toContain('data-local-pool-choices');
        expect(pool).not.toContain('更多设置');
    });

    it('Navidrome未配置且没有设置回调时只展示说明，桌面有回调时显示按钮', () => {
        const props = { focusedAlbumIndex: 0, setFocusedAlbumIndex: vi.fn(), homeActions: {} as never, overview: {} as never,
            directoryKey: 'navidrome', theme: DEFAULT_THEME, isDaylight: false };
        const html = renderToStaticMarkup(React.createElement(NavidromeGrid3DView, props));
        expect(html).toContain('navidrome.notConfigured');
        expect(html).not.toContain('<button');
        expect(renderToStaticMarkup(React.createElement(NavidromeGrid3DView, { ...props, onOpenSettings: vi.fn() }))).toContain('navidrome.settings');
    });

    it('Native歌曲操作行隐藏设置齿轮并保留收藏和返回，桌面继续显示设置', () => {
        const props = { like: { isLiked: false, disabled: false, onLike: vi.fn() }, onLocatePlayingSong: vi.fn(), onNavigateHome: vi.fn(), onOpenSettings: vi.fn() };
        platform.car = true;
        const html = renderToStaticMarkup(React.createElement(SongActions, props));
        expect(html).toContain('ui.backToHome');
        expect(html).not.toContain('aria-label="ui.options"');
        expect(html).toContain('lucide-heart');
        platform.car = false;
        expect(renderToStaticMarkup(React.createElement(SongActions, props))).toContain('aria-label="ui.options"');
        platform.car = true;
    });
});
