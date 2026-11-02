import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { motionValue } from 'framer-motion';
import { describe, expect, it, vi } from 'vitest';
import { PlayerState } from '@/types';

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
vi.mock('@/components/ProgressBar', () => ({ default: () => React.createElement('div', { 'data-test-progress': true }) }));
vi.mock('@/components/shared/CustomSelect', () => ({ CustomSelect: () => React.createElement('button', { 'aria-label': 'car.background' }) }));

import FloatingPlayerControls from '@/components/FloatingPlayerControls';
import CarPlayerControls from '@/components/floating-player/CarPlayerControls';
import { useAppViewStore } from '@/stores/useAppViewStore';

type ActionElement = React.ReactElement<{ children?: React.ReactNode; 'data-car-action'?: string; onClick?: () => void; onChange?: (value: string) => void }>;
const findAction = (node: React.ReactNode, id: string): ActionElement | undefined => {
    if (!React.isValidElement(node)) return;
    const element = node as ActionElement;
    if (element.props['data-car-action'] === id) return element;
    return React.Children.toArray(element.props.children).map(child => findAction(child, id)).find(Boolean);
};

const renderControls = (isHidden = false) => renderToStaticMarkup(React.createElement(FloatingPlayerControls, {
    currentSong: { name: '测试曲名' }, playerState: PlayerState.PLAYING, currentTime: motionValue(12), duration: 100,
    loopMode: 'off', currentView: 'player', audioSrc: 'test.mp3', canTogglePlay: true, lyrics: null,
    onSeek: vi.fn(), onTogglePlay: vi.fn(), onToggleLoop: vi.fn(), onNavigateToPlayer: vi.fn(), isDaylight: false, isHidden,
    slotPrimary: 'loop', slotSecondary: 'queue', onCommitBottomBarOffset: vi.fn(),
    trackNavigation: { currentTrackKey: 'song-1', onPrev: vi.fn(), onNext: vi.fn(), canPrev: false, canNext: true, prevTitle: null, nextTitle: '下一首', prevLabel: '上一首', nextLabel: '下一首' },
    slotContext: { onShuffle: vi.fn(), canShuffle: false, onLike: vi.fn(), isLiked: false, likeDisabled: false, invokeCommandById: vi.fn(), canInvokeCommandById: () => false },
}));

describe('车机播放页常驻操作栏', () => {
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
            title: '曲名', playerState: PlayerState.PLAYING, currentTime: motionValue(12), duration: 100, canTogglePlay: true,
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
