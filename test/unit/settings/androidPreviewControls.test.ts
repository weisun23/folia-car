// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { motionValue } from 'framer-motion';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ThemePreview from '../../../src/components/modal/theme-park/ThemeParkPreview';
import { DEFAULT_THEME } from '../../../src/services/baseThemes';

// 验证48px预览控制移出车机画布，普通Web继续覆盖布局，动作与数据源保持一致。
const platform = vi.hoisted(() => ({ native: true }));
vi.mock('../../../src/android/nativeBridge', () => ({ isAndroidCar: () => platform.native }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../../../src/components/visualizer/VisualizerRenderer', () => ({ default: () => React.createElement('div', { 'data-artwork': true }) }));
vi.mock('../../../src/components/visualizer/registry', () => ({ getVisualizerScopedSeed: (_mode: string, seed: string) => seed }));
vi.mock('../../../src/components/visualizer/window/VisPlaygroundSampleStage', () => ({
    default: ({ children }: React.PropsWithChildren) => React.createElement('div', null, children),
    SampleBox: ({ children, room }: React.PropsWithChildren<{ room: string }>) => React.createElement('div', { 'data-sample-box': true, 'data-room': room }, children),
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
afterEach(() => { act(() => root?.unmount()); root = undefined; document.body.replaceChildren(); platform.native = true; });

describe('车机预览控制不遮挡画面', () => {
    it.each([true, false])('主题预览在Native=%s时选择对应控件位置并保留点击', native => {
        platform.native = native;
        const host = document.createElement('div');
        document.body.append(host);
        root = createRoot(host);
        const clock = motionValue(0);
        const onTogglePause = vi.fn();
        const onPreviewSourceChange = vi.fn();
        act(() => root!.render(React.createElement(ThemePreview, {
            theme: DEFAULT_THEME, mode: 'dark', name: '主题', description: '', visualizerMode: 'classic', staticMode: false,
            visualizerOpacity: 1, showSubtitleTranslation: false, lyricsFontScale: 1, currentTime: clock, progressTime: clock,
            currentLineIndex: 0, audioPower: clock, audioBands: { bass: clock, lowMid: clock, mid: clock, vocal: clock, treble: clock },
            isPaused: false, onTogglePause, previewSource: 'builtin', onPreviewSourceChange, liveContent: null, boxRef: { current: null },
        })));
        const sample = host.querySelector('[data-sample-box]')!;
        const pause = host.querySelector<HTMLButtonElement>('[aria-label="ui.pausePreview"]')!;
        const source = host.querySelector('[data-car-preview-source]')!;
        expect(sample.contains(pause)).toBe(!native);
        expect(sample.contains(source)).toBe(!native);
        expect(host.querySelectorAll('[data-car-preview-source]')).toHaveLength(1);
        act(() => { pause.click(); source.querySelectorAll('button')[1].click(); });
        expect(onTogglePause).toHaveBeenCalledOnce();
        expect(onPreviewSourceChange).toHaveBeenCalledWith('live');
    });
});
