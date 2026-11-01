// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { motionValue } from 'framer-motion';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RingLine } from '../../../src/components/visualizer/claddagh/CladdaghRingLine';
import type { Line, Theme } from '../../../src/types';

// 真实挂载环形歌词，复现旧WebView没有DocumentTimeline时初始化与角度更新报错。
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('../../../src/components/visualizer/claddagh/claddaghLayout', async importOriginal => {
    const original = await importOriginal<typeof import('../../../src/components/visualizer/claddagh/claddaghLayout')>();
    return { ...original, buildMeasuredSpacingInfo: (items: object[]) => items.map((item, index) => ({ ...item, startAngle: index * 0.1, nominalAngle: index * 0.1, scaleFactor: 1 })) };
});
let root: Root | undefined;
afterEach(() => { act(() => root?.unmount()); root = undefined; document.body.replaceChildren(); vi.restoreAllMocks(); });

describe('Claddagh旧核文档时钟', () => {
    it('没有document.timeline也能挂载、追随歌曲时间和旋转角度', () => {
        expect(document.timeline).toBeUndefined();
        const host = document.body.appendChild(document.createElement('div'));
        root = createRoot(host);
        const line: Line = { fullText: 'ABC', startTime: 0, endTime: 3, words: [{ text: 'ABC', startTime: 0, endTime: 3 }] };
        const time = motionValue(0.5), angle = motionValue(0);
        expect(() => act(() => root!.render(React.createElement(RingLine, {
            line, lines: [line], lineIndex: 0, centerLineIndex: 0, currentTime: time, lineOffset: angle,
            theme: { primaryColor: '#fff', accentColor: '#f80', fontStyle: 'sans' } as Theme,
            Rx: 300, Ry: 150, audioPower: motionValue(0), containerWidth: 1280, containerHeight: 720,
            activeSpacingInfo: [], renderBaseIndex: 0,
        })))).not.toThrow();
        expect(host.querySelectorAll('span')).toHaveLength(3);
        const before = host.querySelector('span')!.style.transform;
        act(() => { time.set(1.5); angle.set(0.5); });
        expect(host.querySelector('span')!.style.transform).not.toBe(before);
    });
});
