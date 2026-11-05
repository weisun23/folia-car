// @vitest-environment jsdom
import React, { act, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { motionValue } from 'framer-motion';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_THEME } from '../../../src/services/baseThemes';
import type { FumeArticleLayout, FumeBlock } from '../../../src/components/visualizer/fume/fumeTypes';
import type { FumeStageDriver, FumeStageScene } from '../../../src/components/visualizer/fume/fumeStage';
import { createFumeCameraState } from '../../../src/components/visualizer/fume/fumeCameraStep';
import { buildWordRangesFromWords } from '../../../src/components/visualizer/fume/fumeReveal';
import { useFumeCanvasStage } from '../../../src/components/visualizer/fume/useFumeCanvasStage';
import { drawFumeLiveBlock } from '../../../src/components/visualizer/fume/fumeCanvasText';

// 保留真实相机与屏幕裁剪，仅替换实际栅格绘制，验证暂停单帧能把当前打印句放入画面。
const platform = vi.hoisted(() => ({ android: false }));
vi.mock('../../../src/android/nativeBridge', () => ({ isAndroidCar: () => platform.android }));
vi.mock('../../../src/components/visualizer/fume/fumeCanvasText', () => ({ drawFumeLiveBlock: vi.fn(), createStaticBlockSnapshot: () => null }));
vi.mock('../../../src/components/visualizer/fume/FumeBackground', () => ({ drawFumeBackground: vi.fn() }));
vi.mock('../../../src/utils/glowBlurQuantize', () => ({ isGlowBlurQuantized: () => false }));

let root: Root | undefined;
const context: Pick<CanvasRenderingContext2D, 'setTransform' | 'clearRect' | 'save' | 'restore' | 'translate' | 'scale' | 'drawImage' | 'globalAlpha'> = {
    setTransform: vi.fn(), clearRect: vi.fn(), save: vi.fn(), restore: vi.fn(), translate: vi.fn(), scale: vi.fn(), drawImage: vi.fn(), globalAlpha: 1,
};
beforeEach(() => {
    platform.android = false;
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    // 只替换本 hook 实际消费的 2D 重载，并明确列出绘制桩提供的接口。
    const canvasPrototype: { getContext(contextId: '2d'): CanvasRenderingContext2D | null } = HTMLCanvasElement.prototype;
    vi.spyOn(canvasPrototype, 'getContext').mockReturnValue(context as CanvasRenderingContext2D);
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
    vi.spyOn(performance, 'now').mockReturnValue(0);
    vi.mocked(drawFumeLiveBlock).mockClear();
});
afterEach(async () => {
    await act(async () => root?.unmount());
    root = undefined;
    document.body.textContent = '';
    vi.restoreAllMocks();
});

const fixture = (staticMode = true) => {
    const text = 'ABCDEFGHIJ';
    const line = { fullText: text, startTime: 2, endTime: 4, words: [{ text, startTime: 2, endTime: 4 }] };
    const graphemes = Array.from(text);
    const block: FumeBlock = {
        id: 'focus', sourceLineIndex: 0, line, variant: 'body', x: 100, y: 100, width: 400, height: 50,
        innerWidth: 400, fontPx: 40, lineHeight: 50, graphemes, wordRanges: buildWordRangesFromWords(line, graphemes),
        prepared: { segments: [text], widths: [400], breakableFitAdvances: [graphemes.map(() => 40)] } as FumeBlock['prepared'],
        layout: { lines: [] } as unknown as FumeBlock['layout'],
        segmentMetas: [{ graphemeStart: 0, graphemeEnd: 10, graphemeCount: 10 }], wordRangeIndexByOffset: [], colorRangeIndexByOffset: [],
        renderLines: [{ id: 'focus-row', text, start: 0, end: 10, graphemes, glyphOffsets: graphemes.map((_, i) => i * 40), segments: [], left: 0, top: 0, width: 400 }],
    };
    const article: FumeArticleLayout = {
        width: 3000, height: 2000, viewportHeight: 552, columns: 3, gap: 12,
        paperBounds: { left: 100, top: 100, right: 2900, bottom: 1900 }, blocks: [block],
        blockBySourceLineIndex: new Map([[0, block]]), chronologicalBlocks: [block],
        firstRenderableStartTime: 2, lastChronologicalRenderEndTime: 4,
    };
    const scene: FumeStageScene = {
        article, lines: [line], theme: DEFAULT_THEME, viewport: { width: 1024, height: 552 },
        backgroundScene: { width: 3000, height: 2000 } as FumeStageScene['backgroundScene'],
        overviewCamera: null, overviewStartTime: Infinity, passedFadeDuration: 1, cameraSpeed: 1, cameraTrackingMode: 'stepped',
        glowIntensity: 1, backgroundObjectOpacity: 1, showPrintStamp: false, textHoldRatio: 1, showText: true, staticMode,
    };
    const driver: FumeStageDriver = {
        currentTime: motionValue(3), audioPower: motionValue(0), cameraState: createFumeCameraState(),
        audioBands: { bass: motionValue(0), lowMid: motionValue(0), mid: motionValue(0), vocal: motionValue(0), treble: motionValue(0) },
        getLineIndex: () => 0, onPrintedContent: vi.fn(),
    };
    return { block, scene, driver };
};
const Stage = ({ scene, driver, paused }: { scene: FumeStageScene; driver: FumeStageDriver; paused: boolean }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    useFumeCanvasStage(canvasRef, scene, driver, paused);
    return React.createElement('canvas', { ref: canvasRef });
};
const mount = async (scene: FumeStageScene, driver: FumeStageDriver, paused: boolean) => {
    root = createRoot(document.body.appendChild(document.createElement('div')));
    await act(async () => root!.render(React.createElement(Stage, { scene, driver, paused })));
};

describe('Fume 暂停单帧相机', () => {
    it.each(['stepped', 'smooth'] as const)('Android 竖屏长行在句末停止过滚并保留原字号（%s）', async cameraTrackingMode => {
        platform.android = true;
        const { block, scene, driver } = fixture();
        scene.viewport = { width: 412, height: 843 };
        scene.cameraTrackingMode = cameraTrackingMode;
        driver.currentTime.set(4);
        await mount(scene, driver, true);
        const camera = driver.cameraState.camera;
        const right = 206 + (block.x + block.renderLines[0].width - camera.x) * camera.scale;
        // 原来末字停在 x=206，左半行已越界，右半屏仍为空白。
        expect(right).toBeGreaterThan(370);
        expect(right).toBeLessThanOrEqual(396);
        expect(camera.scale).toBe(1.28);
        expect(window.requestAnimationFrame).not.toHaveBeenCalled();
    });

    it.each([2, 4])('Android 竖屏可容纳的短行在时间 %s 保持整行可见', async time => {
        platform.android = true;
        const { block, scene, driver } = fixture();
        block.width = 200;
        block.renderLines[0].width = 200;
        block.prepared.widths[0] = 200;
        block.prepared.breakableFitAdvances[0] = block.graphemes.map(() => 20);
        block.renderLines[0].glyphOffsets = block.graphemes.map((_, index) => index * 20);
        scene.viewport = { width: 412, height: 843 };
        driver.currentTime.set(time);
        await mount(scene, driver, true);
        const camera = driver.cameraState.camera;
        const left = 206 + (block.x - camera.x) * camera.scale;
        const right = left + block.renderLines[0].width * camera.scale;
        expect(left).toBeGreaterThanOrEqual(16);
        expect(right).toBeLessThanOrEqual(396);
        expect(camera.scale).toBe(1.28);
    });

    it.each([[false, 412, 843], [true, 1024, 552]] as const)('Web/横屏保留原有末字焦点（Android=%s，%s×%s）', async (android, width, height) => {
        platform.android = android;
        const { scene, driver } = fixture();
        scene.viewport = { width, height };
        driver.currentTime.set(4);
        await mount(scene, driver, true);
        expect(driver.cameraState.camera.x).toBe(500);
    });

    it('Android 竖屏按当前换行后的边界约束，并保留漂浮和总览', async () => {
        platform.android = true;
        const { block, scene, driver } = fixture(false);
        const firstRow = block.renderLines[0];
        firstRow.end = 5;
        firstRow.width = 200;
        firstRow.graphemes = block.graphemes.slice(0, 5);
        firstRow.glyphOffsets = [0, 40, 80, 120, 160];
        block.renderLines.push({ ...firstRow, id: 'second-row', start: 5, end: 10, left: 80, top: 50 });
        scene.viewport = { width: 412, height: 843 };
        driver.currentTime.set(4);
        await mount(scene, driver, true);
        const camera = driver.cameraState.camera;
        const left = 206 + (block.x + 80 - camera.x) * camera.scale;
        expect(left).toBeGreaterThanOrEqual(16);
        expect(left + 200 * camera.scale).toBeLessThanOrEqual(396);
        expect(camera.y).not.toBe(175);
        scene.overviewCamera = { x: 800, y: 700, scale: 0.4 };
        scene.overviewStartTime = 8;
        driver.currentTime.set(10);
        await act(async () => root!.render(React.createElement(Stage, { scene: { ...scene }, driver, paused: true })));
        expect(driver.cameraState.camera.scale).toBeCloseTo(0.4, 2);
        expect(driver.cameraState.camera.x).toBeGreaterThan(700);
        expect(window.requestAnimationFrame).not.toHaveBeenCalled();
    });

    it.each([true, false])('暂停3秒挂载即绘制当前句且不靠续帧收敛（静态背景=%s）', async staticMode => {
        const { block, scene, driver } = fixture(staticMode);
        await mount(scene, driver, true);
        expect(vi.mocked(drawFumeLiveBlock).mock.calls.map(call => call[1].id)).toContain(block.id);
        const camera = driver.cameraState.camera;
        expect(Math.abs(camera.x - 300)).toBeLessThan(8);
        expect(Math.abs(camera.y - 125)).toBeLessThan(8);
        expect([camera.velocityX, camera.velocityY, camera.velocityScale]).toEqual([0, 0, 0]);
        expect(window.requestAnimationFrame).not.toHaveBeenCalled();
    });

    it('正常播放首帧保留文章中心到当前句的过渡并继续请求后续帧', async () => {
        const { scene, driver } = fixture();
        await mount(scene, driver, false);
        expect(driver.cameraState.camera.x).toBe(1500);
        expect(driver.cameraState.camera.y).toBe(1000);
        expect(driver.cameraState.retarget.bridgeMode).toBe('direct');
        expect(window.requestAnimationFrame).toHaveBeenCalledTimes(1);
        const nextFrame = vi.mocked(window.requestAnimationFrame).mock.calls[0][0];
        driver.currentTime.set(3.15);
        vi.mocked(performance.now).mockReturnValue(150);
        await act(async () => nextFrame(150));
        expect(driver.cameraState.camera.x).toBeLessThan(1500);
    });

    it('暂停后进入文章总览时单帧采用现有overview目标', async () => {
        const { scene, driver } = fixture();
        scene.overviewCamera = { x: 800, y: 700, scale: 0.4 };
        scene.overviewStartTime = 8;
        driver.currentTime.set(10);
        await mount(scene, driver, true);
        expect(driver.cameraState.camera).toMatchObject({ x: 800, y: 700, scale: 0.4, velocityX: 0, velocityY: 0, velocityScale: 0 });
        expect(window.requestAnimationFrame).not.toHaveBeenCalled();
    });
});
