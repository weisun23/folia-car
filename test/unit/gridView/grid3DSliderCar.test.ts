// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Grid3DSlider } from '../../../src/library/suites/grid/home/Grid3DSlider';

// 用真实组件记录滚动工作量；示例卡片不访问账号，也不把 DOM 计数当作真实帧率。
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../../../src/stores/useHomeLayoutSettingsStore', () => ({ useHomeLayoutSettingsStore: (select: (state: object) => unknown) => select({ grid3dCardStyle: 'polaroid' }) }));
vi.mock('../../../src/hooks/useReducedMotionFor', () => ({ useReducedMotionFor: () => false }));
let root: Root;
let host: HTMLDivElement;
const items = Array.from({ length: 101 }, (_, id) => ({ id, name: `QA 示例 ${id}`, coverUrl: `https://y.qq.com/fixture/${id}.jpg` }));
const focusChanged = vi.fn();
const selected = vi.fn();
const render = async (focusedIndex = 50) => {
    await act(async () => root.render(React.createElement(Grid3DSlider, { items, focusedIndex, onFocusedIndexChange: focusChanged, onSelect: selected, isDaylight: false })));
    const slider = host.querySelector<HTMLElement>('[data-grid3d-slider]')!;
    Object.defineProperty(slider, 'clientWidth', { configurable: true, value: 1280 });
    Object.defineProperty(slider, 'scrollWidth', { configurable: true, value: 27880 });
    return slider;
};
beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(1280);
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(720);
    Element.prototype.scrollTo = vi.fn();
    host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
    focusChanged.mockReset(); selected.mockReset();
});
afterEach(async () => {
    await act(async () => root.unmount());
    host.remove(); document.documentElement.removeAttribute('data-folia-car');
    vi.restoreAllMocks(); vi.unstubAllGlobals();
});
const scrollStyleWrites = async (slider: HTMLElement): Promise<number> => {
    const transform = vi.spyOn(CSSStyleDeclaration.prototype, 'transform', 'set');
    const opacity = vi.spyOn(CSSStyleDeclaration.prototype, 'opacity', 'set');
    const zIndex = vi.spyOn(CSSStyleDeclaration.prototype, 'zIndex', 'set');
    slider.scrollLeft = 51 * 266 + 1;
    await act(async () => slider.dispatchEvent(new Event('scroll', { bubbles: true })));
    return transform.mock.calls.length + opacity.mock.calls.length + zIndex.mock.calls.length;
};

describe('车机首页滑条工作量', () => {
    it('普通 Web 保留原有卡片窗口、封面和连续缩放', async () => {
        const slider = await render();
        expect(slider.querySelectorAll('[data-grid3d-index]')).toHaveLength(37);
        expect(slider.querySelectorAll('img')).toHaveLength(25);
        expect(await scrollStyleWrites(slider)).toBe(111);
    });
    it('Android 只渲染视口及缓冲卡片，滚动不逐卡写缩放样式', async () => {
        document.documentElement.dataset.foliaCar = 'true';
        const slider = await render();
        const measurements = { cards: slider.querySelectorAll('[data-grid3d-index]').length, covers: slider.querySelectorAll('img').length, styleWrites: await scrollStyleWrites(slider) };
        expect(measurements).toEqual({ cards: 11, covers: 9, styleWrites: 0 });
        expect(focusChanged).toHaveBeenCalledWith(51);
    });
    it('Android 仍可聚焦和打开列表末尾的内容', async () => {
        document.documentElement.dataset.foliaCar = 'true';
        const slider = await render(100);
        const last = slider.querySelector<HTMLElement>('[data-grid3d-index="100"]')!;
        await act(async () => last.click());
        expect(selected).toHaveBeenCalledWith(items[100], 100);
        expect(slider.querySelector('img[src*="/100.jpg"]')).not.toBeNull();
    });
});
