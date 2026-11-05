import { describe, expect, it } from 'vitest';
import { buildHomeSurfacePresentation } from '../../../src/components/app/presentation/buildHomeSurfacePresentation';

// test/unit/navigation/homeSurfacePresentation.test.ts

describe('buildHomeSurfacePresentation', () => {
    it('Android搜索遮住首页时停止绘制并保留原节点，关闭后恢复', () => {
        const input = { currentView: 'home', isSettingsModalOpen: false, isPanelOpen: false, isAndroidCar: true, isSearchOpen: true };
        expect(buildHomeSurfacePresentation(input)).toEqual({ shouldKeepHomeMounted: true, shouldShowHomeSurface: false, shouldRevealHomeSurface: false });
        expect(buildHomeSurfacePresentation({ ...input, isSearchOpen: false })).toEqual({ shouldKeepHomeMounted: true, shouldShowHomeSurface: true, shouldRevealHomeSurface: true });
        expect(buildHomeSurfacePresentation({ ...input, isAndroidCar: false }).shouldRevealHomeSurface).toBe(true);
    });
    it('shows Home only on an unobstructed home view', () => {
        expect(buildHomeSurfacePresentation({
            currentView: 'home',
            isSettingsModalOpen: false,
            isPanelOpen: false,
        })).toEqual({
            shouldKeepHomeMounted: true,
            shouldShowHomeSurface: true,
            shouldRevealHomeSurface: true,
        });
    });

    it('does not remount Home behind player panel overlays', () => {
        expect(buildHomeSurfacePresentation({
            currentView: 'player',
            isSettingsModalOpen: false,
            isPanelOpen: true,
        })).toEqual({
            shouldKeepHomeMounted: false,
            shouldShowHomeSurface: false,
            shouldRevealHomeSurface: false,
        });
    });

    it('does not remount Home behind settings opened from the player view', () => {
        expect(buildHomeSurfacePresentation({
            currentView: 'player',
            isSettingsModalOpen: true,
            isPanelOpen: false,
        })).toEqual({
            shouldKeepHomeMounted: false,
            shouldShowHomeSurface: false,
            shouldRevealHomeSurface: false,
        });
    });

    it('does not reveal Home while player view waits for delayed unmount', () => {
        expect(buildHomeSurfacePresentation({
            currentView: 'player',
            isSettingsModalOpen: false,
            isPanelOpen: false,
        })).toEqual({
            shouldKeepHomeMounted: false,
            shouldShowHomeSurface: false,
            shouldRevealHomeSurface: false,
        });
    });

    // 2026-10-09：设置弹窗盖在首页上时资料库原地留着——挂着、显示在半透明遮罩下面，只是不可交互。
    it('keeps Home mounted and visible, but not interactive, under the settings dialog', () => {
        expect(buildHomeSurfacePresentation({
            currentView: 'home',
            isSettingsModalOpen: true,
            isPanelOpen: false,
        })).toEqual({
            shouldKeepHomeMounted: true,
            shouldShowHomeSurface: false,
            shouldRevealHomeSurface: true,
        });
    });

    it('Android设置完整页隐藏首页但保留挂载，关闭后恢复当前首页', () => {
        const input = { currentView: 'home', isSettingsModalOpen: true, isPanelOpen: false, isAndroidCar: true };
        expect(buildHomeSurfacePresentation(input)).toEqual({
            shouldKeepHomeMounted: true,
            shouldShowHomeSurface: false,
            shouldRevealHomeSurface: false,
        });
        expect(buildHomeSurfacePresentation({ ...input, isSettingsModalOpen: false })).toEqual({
            shouldKeepHomeMounted: true,
            shouldShowHomeSurface: true,
            shouldRevealHomeSurface: true,
        });
        expect(buildHomeSurfacePresentation({ ...input, currentView: 'player' }).shouldKeepHomeMounted).toBe(true);
    });

    it('Android播放页保留当前资料库和目录会话，但隐藏绘制并停止交互', () => {
        for (const isPanelOpen of [false, true]) {
            for (const isSettingsModalOpen of [false, true]) {
                expect(buildHomeSurfacePresentation({ currentView: 'player', isSettingsModalOpen, isPanelOpen, isAndroidCar: true })).toEqual({
                    shouldKeepHomeMounted: true,
                    shouldShowHomeSurface: false,
                    shouldRevealHomeSurface: false,
                });
            }
        }
        expect(buildHomeSurfacePresentation({ currentView: 'removed-view', isSettingsModalOpen: false, isPanelOpen: false, isAndroidCar: true }).shouldKeepHomeMounted).toBe(false);
    });

    it('hides Home while the player panel covers it', () => {
        for (const isSettingsModalOpen of [false, true]) {
            expect(buildHomeSurfacePresentation({
                currentView: 'home',
                isSettingsModalOpen,
                isPanelOpen: true,
            })).toEqual({
                shouldKeepHomeMounted: true,
                shouldShowHomeSurface: false,
                shouldRevealHomeSurface: false,
            });
        }
    });

});
