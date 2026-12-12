// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AndroidMosaicWall } from '../../../src/library/suites/grid/shared/AndroidMosaicWall';
import { androidLibraryMoving } from '../../../src/stores/motionSignals';
import { markAndroidLibraryMotion, releaseAndroidLibraryMotion } from '../../../src/hooks/useAndroidCachedCover';
import { getMosaicCard } from '../../../src/library/suites/grid/shared/androidMosaicLayout';

// 保留真实Motion订阅与缓存owner契约，观察视口之外的数据访问及隐藏恢复。
const probe = vi.hoisted(() => ({ values: [] as Array<import('framer-motion').MotionValue<number>>, reads: 0, coverReads: 0, visibilityQueries: 0 }));
vi.mock('../../../src/library/suites/grid/shared/androidMosaicLayout', async original => {
    const actual = await original<typeof import('../../../src/library/suites/grid/shared/androidMosaicLayout')>();
    return { ...actual, getMosaicVisibleIndexes: (...args: Parameters<typeof actual.getMosaicVisibleIndexes>) => {
        probe.visibilityQueries++;
        return actual.getMosaicVisibleIndexes(...args);
    } };
});
vi.mock('framer-motion', async original => {
    const actual = await original<typeof import('framer-motion')>();
    return { ...actual, useMotionValue: (initial: number) => { const value = actual.useMotionValue(initial); probe.values.push(value); return value; } };
});
vi.mock('react-i18next', async original => ({ ...await original<typeof import('react-i18next')>(), useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../../../src/hooks/useAndroidCachedCover', async original => ({ ...await original<typeof import('../../../src/hooks/useAndroidCachedCover')>(), useAndroidCachedCover: () => { probe.coverReads++; return 'blob:mosaic-cover'; } }));
let root: Root, host: HTMLDivElement;
beforeEach(() => {
    probe.values = []; probe.reads = 0; probe.coverReads = 0; probe.visibilityQueries = 0;
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(1024);
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(600);
    host = document.body.appendChild(document.createElement('div')); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const items = new Proxy(Array.from({ length: 3000 }, (_, index) => ({ id: String(index), name: `歌曲${index}` })), {
    get(target, key, receiver) { if (typeof key === 'string' && /^\d+$/.test(key)) probe.reads++; return Reflect.get(target, key, receiver); },
});

describe('Android 拼贴运行时', () => {
    it('缓冲范围内往返拖动复用挂载列表，边缘所有可见卡片仍在且补页强制刷新', async () => {
        const onSelect = vi.fn();
        await act(async () => root.render(React.createElement(AndroidMosaicWall, { items, onSelect })));
        const [x, y] = probe.values;
        const origin = { x: x.get(), y: y.get() };
        const indexes = new Set(Array.from(host.querySelectorAll('[data-car-mosaic-card]')).map(card => Number(card.getAttribute('data-car-cover-index'))));
        const cover = host.querySelector('img');
        probe.visibilityQueries = 0; probe.reads = 0; probe.coverReads = 0;
        for (const delta of [32, 64, -64, 0]) {
            await act(async () => { x.set(origin.x + delta); y.set(origin.y + delta); });
            // 缓冲可少刷新；实际可见的卡片一张都不能少，不能靠空白边缘降低渲染数量。
            for (let index = 0; index < 3000; index++) {
                const card = getMosaicCard(index, 1024 / 18);
                if (card.x < -x.get() + 1024 && card.x + card.width > -x.get() && card.y < -y.get() + 600 && card.y + card.height > -y.get()) expect(indexes.has(index), `可见卡片${index}`).toBe(true);
            }
        }
        expect(probe.visibilityQueries).toBe(0);
        expect(probe.reads).toBe(0);
        expect(probe.coverReads).toBe(0);
        expect(host.querySelector('img')).toBe(cover);
        await act(async () => x.set(origin.x + 65));
        expect(probe.visibilityQueries).toBeGreaterThan(0);
        probe.visibilityQueries = 0;
        await act(async () => root.render(React.createElement(AndroidMosaicWall, { items: items.slice(0, 100), onSelect })));
        expect(probe.visibilityQueries).toBeGreaterThan(0);
        probe.visibilityQueries = 0;
        await act(async () => root.render(React.createElement(AndroidMosaicWall, { items, onSelect })));
        expect(probe.visibilityQueries).toBeGreaterThan(0);
    });
    it('跨视口边界只渲染新进入的卡片，保留卡片不重复执行封面hook', async () => {
        await act(async () => root.render(React.createElement(AndroidMosaicWall, { items, onSelect: vi.fn() })));
        const before = new Set(Array.from(host.querySelectorAll('[data-car-mosaic-card]')).map(card => card.getAttribute('data-car-cover-index')));
        probe.coverReads = 0;
        await act(async () => probe.values[0].set(probe.values[0].get() - 160));
        const after = Array.from(host.querySelectorAll('[data-car-mosaic-card]')).map(card => card.getAttribute('data-car-cover-index'));
        const entered = after.filter(index => !before.has(index)).length;
        expect(entered).toBeGreaterThan(0);
        expect(probe.coverReads).toBe(entered);
    });
    it('短距离折返保留已显示封面，停稳后撤下途中经过的卡片', async () => {
        vi.useFakeTimers();
        await act(async () => root.render(React.createElement(AndroidMosaicWall, { items, onSelect: vi.fn() })));
        const [x, y] = probe.values;
        const startX = x.get(), startY = y.get();
        const images = () => Array.from(host.querySelectorAll('[data-car-mosaic-card] img'));
        const initial = images();
        await act(async () => x.set(startX - 160));
        await act(async () => y.set(startY - 110));
        await act(async () => x.set(startX));
        await act(async () => y.set(startY));
        expect(initial.filter(image => !image.isConnected)).toHaveLength(0);
        expect(images().length).toBeGreaterThan(initial.length);
        await act(async () => vi.advanceTimersByTimeAsync(200));
        const settled = images();
        expect(settled).toHaveLength(initial.length);
        expect(initial.every((image, index) => image === settled[index])).toBe(true);
        await act(async () => x.set(startX - 2200));
        expect(initial.some(image => image.isConnected)).toBe(false);
    });
    it('追加补页不改变已显示卡片坐标或用户拖动位置', async () => {
        const onSelect = vi.fn();
        await act(async () => root.render(React.createElement(AndroidMosaicWall, { items: items.slice(0, 24), onSelect })));
        const [x, y] = probe.values;
        await act(async () => { x.set(x.get() + 25); y.set(y.get() - 10); });
        const position = [x.get(), y.get()];
        const card = host.querySelector<HTMLElement>('[data-car-cover-index="0"]')!;
        const rect = card.getAttribute('style');
        await act(async () => root.render(React.createElement(AndroidMosaicWall, { items, onSelect })));
        expect([x.get(), y.get()]).toEqual(position);
        expect(host.querySelector('[data-car-cover-index="0"]')).toBe(card);
        expect(card.getAttribute('style')).toBe(rect);
    });
    it('只读取挂载视口，微小位移不重建React卡片；隐藏保留图片、位置并仅释放自己owner', async () => {
        vi.useFakeTimers();
        const props = { items, onSelect: vi.fn() };
        await act(async () => root.render(React.createElement(AndroidMosaicWall, props)));
        const count = host.querySelectorAll('[data-car-mosaic-card]').length;
        expect(count).toBeGreaterThan(0); expect(count).toBeLessThan(100); expect(probe.reads).toBeLessThan(100);
        const cover = host.querySelector('img');
        const [x] = probe.values;
        const beforeReads = probe.reads;
        await act(async () => x.set(x.get() + 0.001));
        expect(probe.reads).toBe(beforeReads);
        expect(androidLibraryMoving.get()).toBe(true);
        const other = {}; markAndroidLibraryMotion(other);
        await act(async () => root.render(React.createElement(AndroidMosaicWall, { ...props, paused: true })));
        expect(androidLibraryMoving.get()).toBe(true);
        releaseAndroidLibraryMotion(other);
        expect(androidLibraryMoving.get()).toBe(false);
        expect(host.querySelector('img')).toBe(cover);
        const position = x.get();
        await act(async () => root.render(React.createElement(AndroidMosaicWall, props)));
        expect(x.get()).toBe(position);
    });

    it('定位原始索引并复用选择/入队/移除回调，补页保留相机', async () => {
        const onSelect = vi.fn(), onAddToQueue = vi.fn(), onRemove = vi.fn();
        const props = { items, focusedIndex: 2999, onSelect, onAddToQueue };
        await act(async () => root.render(React.createElement(AndroidMosaicWall, props)));
        const card = host.querySelector('[data-car-cover-index="2999"]')!;
        expect(card).not.toBeNull();
        act(() => (card.querySelector('[data-car-mosaic-select]') as HTMLButtonElement).click());
        expect(onSelect).toHaveBeenCalledWith(2999);
        act(() => (card.querySelector('[aria-label="navidrome.addToQueue"]') as HTMLButtonElement).click());
        expect(onAddToQueue).toHaveBeenCalledWith(2999);
        await act(async () => root.render(React.createElement(AndroidMosaicWall, { ...props, onRemove })));
        act(() => (host.querySelector('[data-car-cover-index="2999"] [aria-label="car.removeTrack"]') as HTMLButtonElement).click());
        expect(onRemove).toHaveBeenCalledWith(2999);
    });

    it('拖动后点击不会误播，下一次明确点击仍可选择', async () => {
        const onSelect = vi.fn();
        await act(async () => root.render(React.createElement(AndroidMosaicWall, { items, onSelect })));
        const button = host.querySelector<HTMLButtonElement>('[data-car-mosaic-select]')!;
        const pointer = (type: string, clientX: number, buttons: number) => button.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX, clientY: 30, buttons }));
        act(() => { pointer('pointerdown', 20, 1); pointer('pointermove', 80, 1); pointer('pointerup', 80, 0); button.click(); });
        expect(onSelect).not.toHaveBeenCalled();
        act(() => { pointer('pointerdown', 20, 1); pointer('pointerup', 20, 0); button.click(); });
        expect(onSelect).toHaveBeenCalledTimes(1);
    });
});
