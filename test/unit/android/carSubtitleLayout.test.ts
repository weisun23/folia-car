// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { MotionValue } from 'framer-motion';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlayerBottomBarLayoutContext } from '@/components/floating-player/PlayerBottomBarLayoutContext';
import { usePlayerSubtitleBottomPx } from '@/hooks/usePlayerBottomBarBottomPx';

// 字幕读取与底栏相同的CSS预算，离散显隐不会保留桌面净空或污染预览。
vi.mock('@/android/nativeBridge', () => ({ isAndroidCar: () => true }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => {
    document.documentElement.style.removeProperty('--car-player-room');
    delete document.documentElement.dataset.carControlsHidden;
    delete document.documentElement.dataset.carPlayerLayout;
});

describe('车机字幕与播放栏净空同步', () => {
    it('详情显示、闲置隐藏、恢复与窗口断点变化均同步MotionValue，卸载后停止监听', async () => {
        const root = createRoot(document.createElement('div'));
        let bottom!: MotionValue<number>;
        function Probe() { bottom = usePlayerSubtitleBottomPx(false); return null; }
        document.documentElement.style.setProperty('--car-player-room', '176px');
        try {
            await act(async () => root.render(React.createElement(PlayerBottomBarLayoutContext.Provider, { value: true }, React.createElement(Probe))));
            expect(bottom.get()).toBe(184);
            await act(async () => {
                document.documentElement.style.setProperty('--car-player-room', '16px');
                document.documentElement.dataset.carControlsHidden = 'true';
            });
            expect(bottom.get()).toBe(32);
            await act(async () => {
                document.documentElement.style.setProperty('--car-player-room', '176px');
                document.documentElement.dataset.carControlsHidden = 'false';
            });
            expect(bottom.get()).toBe(184);
            await act(async () => {
                document.documentElement.style.setProperty('--car-player-room', '160px');
                window.dispatchEvent(new Event('resize'));
            });
            expect(bottom.get()).toBe(168);
        } finally { await act(async () => root.unmount()); }
        document.documentElement.style.setProperty('--car-player-room', '16px');
        document.documentElement.dataset.carControlsHidden = 'true';
        window.dispatchEvent(new Event('resize'));
        await Promise.resolve();
        expect(bottom.get()).toBe(168);
    });

    it('非播放页的预览保持原有112px净空，不读取车机详情栏预算', async () => {
        const root = createRoot(document.createElement('div'));
        let bottom!: MotionValue<number>;
        function Probe() { bottom = usePlayerSubtitleBottomPx(false); return null; }
        document.documentElement.style.setProperty('--car-player-room', '176px');
        try {
            await act(async () => root.render(React.createElement(Probe)));
            expect(bottom.get()).toBe(112);
        } finally { await act(async () => root.unmount()); }
    });
});
