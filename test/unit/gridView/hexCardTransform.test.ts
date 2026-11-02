import { describe, expect, it } from 'vitest';
import {
    applyHexCardFrameStyles,
    computeHexCardFrame,
    type HexCardFrameStyleCache,
} from '../../../src/library/suites/grid/shared/hexCardTransform';
import type { HexGridCoord } from '../../../src/library/suites/grid/shared/hexViewport';

// Verifies GridView card-frame math and cached style application.
const makeCoord = (baseX: number, baseY = 0): HexGridCoord => ({
    index: 0,
    cube: { x: 0, y: 0, z: 0 },
    baseX,
    baseY,
});

const options = {
    clipRadius: 500,
    maxDistance: 500,
    lodStart: 340,
    lodEnd: 385,
};

const createFakeTarget = () => {
    const writes: string[] = [];
    const values: Record<string, string> = {};
    const style: Record<string, unknown> = {
        setProperty: (name: string, value: string) => {
            values[name] = value;
            writes.push(`${name}:${value}`);
        },
    };

    for (const key of ['display', 'transform', 'opacity', 'zIndex']) {
        Object.defineProperty(style, key, {
            get: () => values[key] ?? '',
            set: (value: string) => {
                values[key] = value;
                writes.push(`${key}:${value}`);
            },
        });
    }

    return {
        target: { style } as any,
        values,
        writes,
    };
};

describe('hexCardTransform', () => {
    it('Android动作在同一可操作区只保持开关值，拖动缩放仍连续更新', () => {
        const nativeOptions = { ...options, discreteActions: true };
        const centered = computeHexCardFrame(makeCoord(0), 0, 0, nativeOptions);
        const moved = computeHexCardFrame(makeCoord(0), 20, 0, nativeOptions);
        expect(moved.transform).not.toBe(centered.transform);
        expect(moved.opacity).not.toBe(centered.opacity);
        expect(moved.playOpacity).toBe('1');
        expect(moved.playScale).toBe('1');
        expect(moved.playPointerEvents).toBe('auto');
        const cache: HexCardFrameStyleCache = {};
        const { target, writes } = createFakeTarget();
        applyHexCardFrameStyles(target, centered, cache);
        writes.length = 0;
        applyHexCardFrameStyles(target, moved, cache);
        expect(writes.some(value => value.startsWith('--'))).toBe(false);
    });

    it('Android按钮离开可操作区时关闭，远端队列操作不逐像素渐变', () => {
        const nativeOptions = { ...options, discreteActions: true };
        const focused = computeHexCardFrame(makeCoord(0), 39, 0, nativeOptions);
        const outside = computeHexCardFrame(makeCoord(0), 40, 0, nativeOptions);
        expect(focused.playOpacity).toBe('1');
        expect(outside.playOpacity).toBe('0');
        expect(outside.playPointerEvents).toBe('none');
        expect(computeHexCardFrame(makeCoord(362.5), 0, 0, nativeOptions).queueOpacity).toBe('1');
        expect(computeHexCardFrame(makeCoord(386), 0, 0, nativeOptions).queueOpacity).toBe('0');
    });

    it('computes centered card scale, opacity, layering, and controls', () => {
        const frame = computeHexCardFrame(makeCoord(0), 0, 0, options);

        expect(frame.visible).toBe(true);
        expect(frame.display).toBe('');
        expect(frame.distance).toBe(0);
        expect(frame.transform).toBe('translate3d(0px, 0px, 0) scale(1.1)');
        expect(frame.opacity).toBe('1');
        expect(frame.zIndex).toBe('50');
        expect(frame.queueOpacity).toBe('1');
        expect(frame.queuePointerEvents).toBe('auto');
        expect(frame.playOpacity).toBe('1');
        expect(frame.playScale).toBe('1');
        expect(frame.playPointerEvents).toBe('auto');
    });

    it('marks cards outside the clip radius as hidden', () => {
        const frame = computeHexCardFrame(makeCoord(700), 0, 0, options);

        expect(frame.visible).toBe(false);
        expect(frame.display).toBe('none');
        expect(frame.opacity).toBe('0');
        expect(frame.queueOpacity).toBe('0');
        expect(frame.queuePointerEvents).toBe('none');
        expect(frame.playPointerEvents).toBe('none');
    });

    it('hides cards outside the rectangular viewport even when inside the radial clip', () => {
        const frame = computeHexCardFrame(makeCoord(360), 0, 0, {
            ...options,
            viewportWidth: 400,
            viewportHeight: 400,
            cardWidth: 100,
            cardHeight: 100,
            visibilityBuffer: 0,
        });

        expect(frame.distance).toBe(360);
        expect(frame.visible).toBe(false);
        expect(frame.display).toBe('none');
    });

    it('fades queue controls across the LOD band', () => {
        const frame = computeHexCardFrame(makeCoord(362.5), 0, 0, options);

        expect(frame.visible).toBe(true);
        expect(frame.queueOpacity).toBe('0.5');
        expect(frame.queuePointerEvents).toBe('auto');
        expect(frame.playOpacity).toBe('0');
        expect(frame.playPointerEvents).toBe('none');
    });

    it('skips repeated DOM writes when the cached frame style is unchanged', () => {
        const frame = computeHexCardFrame(makeCoord(0), 0, 0, options);
        const cache: HexCardFrameStyleCache = {};
        const { target, writes } = createFakeTarget();

        expect(applyHexCardFrameStyles(target, frame, cache)).toBe(true);
        const firstWriteCount = writes.length;

        expect(applyHexCardFrameStyles(target, frame, cache)).toBe(false);
        expect(writes).toHaveLength(firstWriteCount);

        const movedFrame = computeHexCardFrame(makeCoord(0), 20, 0, options);
        expect(applyHexCardFrameStyles(target, movedFrame, cache)).toBe(true);
        expect(writes.length).toBeGreaterThan(firstWriteCount);
    });
});
