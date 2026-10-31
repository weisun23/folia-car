import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => ({ native: true, room: { width: 800, height: 600 }, window: { width: 1920, height: 1080 } }));
vi.mock('../../../src/android/nativeBridge', () => ({ isAndroidCar: () => fixture.native }));
vi.mock('../../../src/components/visualizer/preview/LivePicture', () => ({ useBoxSize: () => fixture.room, stageStyle: vi.fn() }));
vi.mock('../../../src/components/visualizer/preview/LyricPreviewContext', () => ({ useWindowSize: () => fixture.window }));
vi.mock('../../../src/components/visualizer/VisualizerHarmonyOverlay', () => ({ HARMONY_TOP_PX: 24, HarmonyTopContext: {} }));
vi.mock('../../../src/components/floating-player/PlayerBottomBarLayoutContext', () => ({ PreviewBottomBarOffsetContext: {} }));
import { SampleBox } from '../../../src/components/visualizer/window/VisPlaygroundSampleStage';

// 旧WebView不支持container units/aspect-ratio；测量结果必须足以给预览提供非零像素宽高。
describe('Android预览尺寸后备', () => {
    it.each([
        [1920, 1080, 800, 600, 'width:800px;height:450px'],
        [1080, 1920, 800, 600, 'width:337.5px;height:600px'],
    ])('窗口%d×%d在%d×%d房间内完整显示', (width, height, roomWidth, roomHeight, expected) => {
        fixture.native = true;
        fixture.window = { width, height };
        fixture.room = { width: roomWidth, height: roomHeight };
        const html = renderToStaticMarkup(React.createElement(SampleBox, { room: 'h-full', className: 'preview', children: '歌词' }));
        expect(html).toContain(expected);
        expect(html).not.toContain('cqw');
    });

    it('非原生平台保留官方container units布局', () => {
        fixture.native = false;
        const html = renderToStaticMarkup(React.createElement(SampleBox, { room: 'h-full', className: 'preview', children: '歌词' }));
        expect(html).toContain('container-type:size');
        expect(html).toContain('100cqw');
    });
});
