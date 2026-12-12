// @vitest-environment jsdom
import React, { act, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { motionValue } from 'framer-motion';
import { describe, expect, it, vi } from 'vitest';
import { PlayerState, type LyricData } from '@/types';

const settingActions = vi.hoisted(() => ({ subtitle: vi.fn(), opacity: vi.fn(), background: vi.fn() }));

vi.mock('@/android/nativeBridge', () => ({ isAndroidCar: () => true }));
vi.mock('react-i18next', async importOriginal => ({ ...await importOriginal<object>(), useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/stores/useVisualizerSettingsStore', () => ({
    useVisualizerSettingsStore: (selector: (state: object) => unknown) => selector({
        backgroundOpacity: 1, visualizerBackgroundMode: 'common', handleSetBackgroundOpacity: settingActions.opacity, handleSetVisualizerBackgroundMode: settingActions.background,
    }),
}));
vi.mock('@/stores/useTypographySettingsStore', () => ({
    useTypographySettingsStore: (selector: (state: object) => unknown) => selector({
        hidePlayerTranslationSubtitle: false, handleToggleHidePlayerTranslationSubtitle: settingActions.subtitle,
    }),
}));
vi.mock('@/components/shared/CustomSelect', () => ({ CustomSelect: () => React.createElement('button', { 'aria-label': 'car.background' }) }));

import FloatingPlayerControls from '@/components/FloatingPlayerControls';
import CarPlayerControls from '@/components/floating-player/CarPlayerControls';
import { useAppViewStore } from '@/stores/useAppViewStore';
import { useLyricSettingsStore } from '@/stores/useLyricSettingsStore';
import { usePlaybackStore } from '@/stores/usePlaybackStore';
import { useAppNavigation } from '@/hooks/useAppNavigation';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type ActionElement = React.ReactElement<{ children?: React.ReactNode; 'data-car-action'?: string; onClick?: () => void; onChange?: (value: string) => void }>;
const findAction = (node: React.ReactNode, id: string): ActionElement | undefined => {
    if (!React.isValidElement(node)) return;
    const element = node as ActionElement;
    if (element.props['data-car-action'] === id) return element;
    return React.Children.toArray(element.props.children).map(child => findAction(child, id)).find(Boolean);
};

const controls = (isHidden = false, currentView: 'home' | 'player' = 'player', lyrics: LyricData | null = null) => (
    React.createElement(FloatingPlayerControls, {
        currentSong: { name: '测试曲名', artists: [{ name: '歌手甲' }, { name: '歌手乙' }] },
        playerState: PlayerState.PLAYING, currentTime: motionValue(12), duration: 100,
        loopMode: 'off', currentView, audioSrc: 'test.mp3', canTogglePlay: true, lyrics,
        onSeek: vi.fn(), onTogglePlay: vi.fn(), onToggleLoop: vi.fn(), onNavigateToPlayer: vi.fn(), isDaylight: false, isHidden,
        slotPrimary: 'loop', slotSecondary: 'queue', onCommitBottomBarOffset: vi.fn(),
        trackNavigation: {
            currentTrackKey: 'song-1', onPrev: vi.fn(), onNext: vi.fn(), canPrev: false, canNext: true,
            prevTitle: null, nextTitle: '下一首', prevLabel: '上一首', nextLabel: '下一首',
        },
        slotContext: {
            onShuffle: vi.fn(), canShuffle: false, onLike: vi.fn(), isLiked: false, likeDisabled: false,
            invokeCommandById: vi.fn(), canInvokeCommandById: () => false,
        },
    })
);

const renderControls = (...args: Parameters<typeof controls>) => renderToStaticMarkup(controls(...args));

describe('车机播放页常驻操作栏', () => {
    it('首页点击更多先通过真实导航进入详情，再打开控制面板，重复点击不重复导航', async () => {
        localStorage.removeItem('open_player_on_launch');
        useAppViewStore.setState({ view: 'home', isPanelOpen: false, panelTab: 'cover' });
        const container = document.createElement('div');
        const root = createRoot(container);
        const togglePlay = vi.fn();
        const navigated = vi.fn();
        function Probe() {
            const navigation = useAppNavigation();
            const isPanelOpen = useAppViewStore(state => state.isPanelOpen);
            useEffect(() => {
                // 复现App的真实退出保护，避免单独测setIsPanelOpen漏掉首页立即关闭的问题。
                if (navigation.currentView !== 'player' && isPanelOpen) useAppViewStore.getState().setIsPanelOpen(false);
            }, [navigation.currentView, isPanelOpen]);
            return React.createElement(CarPlayerControls, {
                currentView: navigation.currentView, title: '曲名', playerState: PlayerState.PLAYING, currentTime: motionValue(12), duration: 100,
                canTogglePlay: true, controlsDisabled: false, primaryColor: 'white', secondaryColor: 'gray', isDaylight: false,
                onTogglePlay: togglePlay, onSeek: vi.fn(), onNavigateToPlayer: () => { navigated(); navigation.navigateToPlayer(); },
                slotContext: { loopMode: 'off', onToggleLoop: vi.fn(), canPrev: false, canNext: true, onPrev: vi.fn(), onNext: vi.fn(),
                    onShuffle: vi.fn(), canShuffle: true, onLike: vi.fn(), isLiked: false, likeDisabled: false, invokeCommandById: vi.fn(), canInvokeCommandById: () => true },
            });
        }
        try {
            await act(async () => root.render(React.createElement(Probe)));
            await act(async () => container.querySelector<HTMLButtonElement>('[data-car-action="more"]')!.click());
            expect(useAppViewStore.getState()).toMatchObject({ view: 'player', panelTab: 'controls', isPanelOpen: true });
            expect(window.location.hash).toBe('#player');
            expect(navigated).toHaveBeenCalledOnce();
            await act(async () => container.querySelector<HTMLButtonElement>('[data-car-action="more"]')!.click());
            expect(navigated).toHaveBeenCalledOnce();
            expect(togglePlay).not.toHaveBeenCalled();
        } finally {
            await act(async () => root.unmount());
            useAppViewStore.setState({ view: 'home', isPanelOpen: false, panelTab: 'cover' });
        }
    });

    it('浏览页单行辨认同名歌曲，宽屏提供进度条，详情不重复渲染进度条', () => {
        const compact = renderControls(false, 'home');
        expect(compact).toContain('data-car-player-layout="compact"');
        expect(compact).toContain('data-car-player-title="true"');
        expect(compact).toContain('歌手甲 / 歌手乙');
        expect(compact).toContain('data-car-compact-progress');
        expect(renderControls().match(/aria-label="ui.progress"/g)).toHaveLength(1);
        expect(compact).toContain('data-player-slot="queue"');
        expect(compact).toContain('data-car-action="more"');
        expect(compact).not.toContain('data-car-player-secondary');
        expect(compact).not.toContain('data-car-action="ai-theme"');
        expect(renderControls()).toContain('data-car-player-layout="detail"');
    });

    it.each(['home', 'player'] as const)('在 %s 单条进度上按歌曲和全局偏移显示来源刻度，保留拖动输入', async view => {
        const line = { fullText: '副歌', startTime: 20, endTime: 25, words: [], isChorus: true };
        const container = document.createElement('div');
        const root = createRoot(container);
        try {
            const bar = controls(false, view, { lines: [{ ...line, chorusOrigin: 'source' }] });
            await act(async () => root.render(bar));
            const marker = container.querySelector<HTMLElement>('[data-chorus-marker]')!;
            expect(marker.style.left).toBe('20%');
            expect(marker.classList.contains('pointer-events-none')).toBe(true);
            await act(async () => {
                usePlaybackStore.setState({ lyricTimelineOffsetMs: 750 });
                useLyricSettingsStore.setState({ globalLyricTimelineOffsetMs: -250 });
            });
            expect(marker.style.left).toBe('20.5%');
            expect(container.querySelectorAll('input[type=range]')).toHaveLength(1);
            const slider = container.querySelector<HTMLInputElement>('input[type=range]')!;
            slider.setPointerCapture = vi.fn();
            slider.dispatchEvent(new Event('pointerdown', { bubbles: true }));
            slider.value = '20.5';
            slider.dispatchEvent(new Event('input', { bubbles: true }));
            expect(bar.props.onSeek).not.toHaveBeenCalled();
            slider.dispatchEvent(new Event('pointerup', { bubbles: true }));
            expect(bar.props.onSeek).toHaveBeenCalledExactlyOnceWith(20.5);
            await act(async () => root.render(React.cloneElement(bar, { duration: 0 })));
            expect(container.querySelector('[data-chorus-marker]')).toBeNull();
            expect(renderControls(false, view, { lines: [line] })).not.toContain('data-chorus-marker');
            expect(renderControls(false, view, { lines: [{ ...line, chorusOrigin: 'text' }] })).not.toContain('data-chorus-marker');
        } finally {
            await act(async () => root.unmount());
            usePlaybackStore.setState({ lyricTimelineOffsetMs: 0 });
            useLyricSettingsStore.setState({ globalLyricTimelineOffsetMs: 0 });
        }
    });

    it.each([0, 1, 99, 100, 110, Number.NaN])('进度条边缘及无效位置不显示刻度（%s 秒）', startTime => {
        const lyrics: LyricData = { lines: [{ fullText: '副歌', startTime, endTime: startTime + 5, words: [], isChorus: true, chorusOrigin: 'source' }] };
        expect(renderControls(false, 'player', lyrics)).not.toContain('data-chorus-marker');
    });

    it('将进度和常用动作合为第二行且只保留一个固定更多入口', () => {
        const html = renderControls();
        expect(html).toMatch(/data-car-player-secondary="true"[\s\S]*data-car-player-progress="true"[\s\S]*data-car-player-actions="true"/);
        expect(html.match(/data-car-action="more"/g)).toHaveLength(1);
        expect(html.indexOf('data-car-action="more"')).toBeLessThan(html.indexOf('data-car-player-progress="true"'));
    });

    it('集中传输控制并提供字幕、背景、AI、歌词样式和更多控制', () => {
        const html = renderControls();
        expect(html).toContain('data-car-player-transport="true"');
        expect(html).toContain('data-car-player-actions="true"');
        expect(html).toContain('car.subtitle');
        expect(html).toContain('car.background');
        expect(html).toContain('car.aiTheme');
        expect(html).toContain('car.lyricStyle');
        expect(html).toContain('car.moreControls');
        expect(html).not.toContain('lyricsTimeline');
        expect(html).toMatch(/data-player-slot="prev"[^>]*disabled=""/);
        expect(html).toMatch(/data-car-action="ai-theme"[^>]*disabled=""/);
    });

    it('空闲隐藏时停止命中且公开隐藏状态', () => {
        expect(renderControls(true)).toContain('data-car-controls-hidden="true"');
    });

    it('字幕、背景和更多控制写入已有真实状态，AI与样式调用已有命令', () => {
        const invokeCommandById = vi.fn();
        // selector 与翻译由本文件替代，直接检查当前布局绑定的操作，不启动浏览器动画。
        const tree = CarPlayerControls({
            currentView: 'player', title: '曲名', playerState: PlayerState.PLAYING, currentTime: motionValue(12), duration: 100, canTogglePlay: true,
            controlsDisabled: false, primaryColor: 'white', secondaryColor: 'gray', isDaylight: false,
            onTogglePlay: vi.fn(), onSeek: vi.fn(), onNavigateToPlayer: vi.fn(),
            slotContext: { loopMode: 'off', onToggleLoop: vi.fn(), canPrev: false, canNext: true, onPrev: vi.fn(), onNext: vi.fn(),
                onShuffle: vi.fn(), canShuffle: true, onLike: vi.fn(), isLiked: false, likeDisabled: false, invokeCommandById, canInvokeCommandById: () => true },
        }) as React.ReactElement;
        findAction(tree, 'subtitle')!.props.onClick!();
        expect(settingActions.subtitle).toHaveBeenCalledWith(true);
        const backgroundSelect = findAction(tree, 'background')!.props.children as ActionElement;
        backgroundSelect.props.onChange!('off');
        expect(settingActions.opacity).toHaveBeenLastCalledWith(0);
        backgroundSelect.props.onChange!('cover');
        expect(settingActions.background).toHaveBeenLastCalledWith('cover');
        expect(settingActions.opacity).toHaveBeenLastCalledWith(1);
        backgroundSelect.props.onChange!('effect');
        expect(settingActions.background).toHaveBeenLastCalledWith('common');
        findAction(tree, 'ai-theme')!.props.onClick!();
        findAction(tree, 'lyric-style')!.props.onClick!();
        expect(invokeCommandById.mock.calls).toEqual([['theme-generate-current'], ['visualizer-picker']]);
        findAction(tree, 'more')!.props.onClick!();
        expect(useAppViewStore.getState().panelTab).toBe('controls');
        expect(useAppViewStore.getState().isPanelOpen).toBe(true);
    });
});
