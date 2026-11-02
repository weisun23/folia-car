// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCarIdleControls } from '@/android/useCarIdleControls';
import { PlayerState } from '@/types';
import { endLoadingToPlay, selectDisplayPlayerState, setPlayerState, startLoadingToPlay, usePlaybackStore } from '@/stores/usePlaybackStore';

// 空闲隐藏不能在浏览、弹窗或拖动期间吞掉操作；切回播放页才重新计时。
vi.mock('@/android/nativeBridge', () => ({ isAndroidCar: () => true }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
beforeEach(() => setPlayerState(PlayerState.PLAYING));
afterEach(() => { vi.useRealTimers(); delete document.documentElement.dataset.carChromeHidden; });

/** 与 App 一样由真实播放 store 决定显隐，切歌只驱动加载标记，不派发触摸事件。 */
function PlaybackProbe({ setHidden, available = true }: { setHidden: (hidden: boolean) => void; available?: boolean }) {
    const playerState = usePlaybackStore(selectDisplayPlayerState);
    useCarIdleControls(available && playerState === PlayerState.PLAYING, setHidden);
    return null;
}
describe('车机播放页空闲操作栏', () => {
    it('沉浸播放自动切歌、加载超过五秒和继续播放时都保持隐藏，触摸才唤回', async () => {
        vi.useFakeTimers();
        const root = createRoot(document.createElement('div'));
        const setHidden = vi.fn();
        try {
            await act(async () => root.render(React.createElement(PlaybackProbe, { setHidden })));
            await act(async () => vi.advanceTimersByTime(5000));
            expect(document.documentElement.dataset.carChromeHidden).toBe('true');
            setHidden.mockClear();
            await act(async () => startLoadingToPlay());
            expect(usePlaybackStore.getState().playerState).toBe(PlayerState.IDLE);
            expect(document.documentElement.dataset.carChromeHidden).toBe('true');
            await act(async () => vi.advanceTimersByTime(9000));
            await act(async () => setPlayerState(PlayerState.PLAYING));
            expect(document.documentElement.dataset.carChromeHidden).toBe('true');
            expect(setHidden).not.toHaveBeenCalledWith(false);
            await act(async () => window.dispatchEvent(new Event('pointerdown')));
            expect(document.documentElement.dataset.carChromeHidden).toBe('false');
        } finally { await act(async () => root.unmount()); }
    });
    it('操作栏可见时切歌沿用触摸后的空闲计时', async () => {
        vi.useFakeTimers();
        const root = createRoot(document.createElement('div'));
        const setHidden = vi.fn();
        try {
            await act(async () => root.render(React.createElement(PlaybackProbe, { setHidden })));
            await act(async () => window.dispatchEvent(new Event('pointerdown')));
            await act(async () => window.dispatchEvent(new Event('pointerup')));
            await act(async () => vi.advanceTimersByTime(4000));
            await act(async () => startLoadingToPlay());
            await act(async () => vi.advanceTimersByTime(1000));
            expect(document.documentElement.dataset.carChromeHidden).toBe('true');
        } finally { await act(async () => root.unmount()); }
    });
    it.each(['暂停', '队列结束', '加载失败'] as const)('沉浸状态下真正%s仍立即显示并停止隐藏计时', async reason => {
        vi.useFakeTimers();
        const root = createRoot(document.createElement('div'));
        const setHidden = vi.fn();
        try {
            await act(async () => root.render(React.createElement(PlaybackProbe, { setHidden })));
            await act(async () => vi.advanceTimersByTime(5000));
            expect(document.documentElement.dataset.carChromeHidden).toBe('true');
            await act(async () => startLoadingToPlay());
            await act(async () => {
                if (reason === '加载失败') endLoadingToPlay();
                else setPlayerState(reason === '暂停' ? PlayerState.PAUSED : PlayerState.IDLE);
            });
            expect(document.documentElement.dataset.carChromeHidden).toBe('false');
            await act(async () => vi.advanceTimersByTime(9000));
            expect(document.documentElement.dataset.carChromeHidden).toBe('false');
        } finally { await act(async () => root.unmount()); }
    });
    it('切歌加载时离开播放页或打开操作层仍唤回，返回后重新计时', async () => {
        vi.useFakeTimers();
        const root = createRoot(document.createElement('div'));
        const setHidden = vi.fn();
        try {
            await act(async () => root.render(React.createElement(PlaybackProbe, { setHidden })));
            await act(async () => vi.advanceTimersByTime(5000));
            await act(async () => startLoadingToPlay());
            await act(async () => root.render(React.createElement(PlaybackProbe, { setHidden, available: false })));
            expect(document.documentElement.dataset.carChromeHidden).toBe('false');
            await act(async () => vi.advanceTimersByTime(9000));
            expect(document.documentElement.dataset.carChromeHidden).toBe('false');
            await act(async () => root.render(React.createElement(PlaybackProbe, { setHidden })));
            await act(async () => vi.advanceTimersByTime(4999));
            expect(document.documentElement.dataset.carChromeHidden).toBe('false');
            await act(async () => vi.advanceTimersByTime(1));
            expect(document.documentElement.dataset.carChromeHidden).toBe('true');
        } finally { await act(async () => root.unmount()); }
    });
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
