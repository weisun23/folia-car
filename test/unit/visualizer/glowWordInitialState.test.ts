// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GlowWordProps } from '../../../src/components/visualizer/GlowWord';

// 车机慢帧或暂停跳转后，新挂载歌词必须直接使用已到达的位置，不等待下一次时钟事件。
const native = vi.hoisted(() => ({ isAndroidCar: vi.fn(() => true) }));
vi.mock('../../../src/android/nativeBridge', () => native);
vi.mock('framer-motion', () => {
    const element = ({ children, animate }: { children?: React.ReactNode; animate?: unknown }) => React.createElement('div', { 'data-state': typeof animate === 'string' ? animate : undefined }, children);
    return { motion: { div: element, span: element }, AnimatePresence: ({ children }: { children?: React.ReactNode }) => children, useMotionValueEvent: vi.fn() };
});
import { GlowWord } from '../../../src/components/visualizer/GlowWord';

beforeAll(() => { (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true; });
afterEach(() => { document.body.innerHTML = ''; native.isAndroidCar.mockReturnValue(true); });

describe('Android 歌词首帧', () => {
    it.each([[3, 'active', true], [6, 'passed', true], [0, 'waiting', true], [3, 'waiting', false]])('位置 %s 在没有后续时钟事件时显示 %s 状态（Android=%s）', async (time, expected, android) => {
        native.isAndroidCar.mockReturnValue(Boolean(android));
        const container = document.createElement('div'); document.body.appendChild(container);
        const root = createRoot(container);
        const props = { word: { text: '歌词', startTime: 2, endTime: 4 }, currentTime: { get: () => time }, config: { id: 'qa-word' }, theme: {}, renderProfile: { wordRevealMode: 'normal', wordLookahead: 0.15, lineRenderEndTime: 5 }, layoutVariants: {}, bodyVariants: {}, baseColor: '#fff', activeColor: '#fff', fontSize: '72px', layoutStyle: {} } as unknown as GlowWordProps<{ id: string }>;
        await act(async () => { root.render(React.createElement(GlowWord, props)); });
        expect(container.querySelector('[data-state]')?.getAttribute('data-state')).toBe(expected);
        await act(async () => { root.unmount(); });
    });
});
