// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useCarIdleControls } from '@/android/useCarIdleControls';

// 空闲隐藏不能在浏览、弹窗或拖动期间吞掉操作；切回播放页才重新计时。
vi.mock('@/android/nativeBridge', () => ({ isAndroidCar: () => true }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { vi.useRealTimers(); delete document.documentElement.dataset.carChromeHidden; });
describe('车机播放页空闲操作栏', () => {
    it('五秒隐藏、触摸唤回，按住拖动时保持显示，释放后再计时', async () => {
        vi.useFakeTimers();
        const root = createRoot(document.createElement('div'));
        const setHidden = vi.fn();
        function Probe() { useCarIdleControls(true, setHidden); return null; }
        try {
            await act(async () => root.render(React.createElement(Probe)));
            await act(async () => vi.advanceTimersByTime(4999));
            expect(setHidden).toHaveBeenLastCalledWith(false);
            await act(async () => vi.advanceTimersByTime(1));
            expect(setHidden).toHaveBeenLastCalledWith(true);
            expect(document.documentElement.dataset.carChromeHidden).toBe('true');
            await act(async () => window.dispatchEvent(new Event('pointerdown')));
            await act(async () => vi.advanceTimersByTime(9000));
            expect(setHidden).toHaveBeenLastCalledWith(false);
            await act(async () => window.dispatchEvent(new Event('pointerup')));
            await act(async () => vi.advanceTimersByTime(5000));
            expect(setHidden).toHaveBeenLastCalledWith(true);
        } finally { await act(async () => root.unmount()); }
    });
    it('离开播放或打开弹窗后保持显示并清除旧计时', async () => {
        vi.useFakeTimers();
        const root = createRoot(document.createElement('div'));
        const setHidden = vi.fn();
        function Probe({ active }: { active: boolean }) { useCarIdleControls(active, setHidden); return null; }
        try {
            await act(async () => root.render(React.createElement(Probe, { active: true })));
            await act(async () => vi.advanceTimersByTime(4000));
            await act(async () => root.render(React.createElement(Probe, { active: false })));
            await act(async () => vi.advanceTimersByTime(9000));
            expect(setHidden).toHaveBeenLastCalledWith(false);
            expect(document.documentElement.dataset.carChromeHidden).toBe('false');
        } finally { await act(async () => root.unmount()); }
    });
});
