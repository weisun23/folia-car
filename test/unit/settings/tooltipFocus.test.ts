// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Tooltip } from '../../../src/components/modal/settings/kit/Tooltip';

// 动画与焦点策略无关；保留实际 Tooltip 事件、portal 与挂载清理。
vi.mock('framer-motion', () => ({
    AnimatePresence: ({ children }: { children: React.ReactNode }) => children,
    motion: { span: React.forwardRef<HTMLSpanElement, React.HTMLAttributes<HTMLSpanElement>>(({ children, role, className, style }, ref) => React.createElement('span', { ref, role, className, style }, children)) },
}));
vi.mock('../../../src/hooks/useReducedMotionFor', () => ({ useReducedMotionFor: () => true }));
let root: Root | undefined;
const errors: unknown[] = [];
const onError = (event: ErrorEvent) => { errors.push(event.error); event.preventDefault(); };
beforeAll(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => { errors.length = 0; window.addEventListener('error', onError); });
afterEach(() => {
    act(() => root?.unmount()); root = undefined;
    window.removeEventListener('error', onError); document.body.textContent = '';
    vi.restoreAllMocks(); vi.unstubAllGlobals();
});

const render = () => {
    const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    act(() => root!.render(React.createElement(Tooltip, { text: '字体提示', children: React.createElement('button', null, '字体') })));
    return host.querySelector('button')!;
};

describe('Tooltip 焦点能力检测', () => {
    it('旧WebView不支持focus-visible选择器时，点击无异常且不显示提示，键盘Tab仍显示', () => {
        vi.stubGlobal('CSS', { supports: () => false });
        const matches = Element.prototype.matches;
        vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) {
            if (selector === ':focus-visible') throw new DOMException('invalid selector', 'SyntaxError');
            return matches.call(this, selector);
        });
        const button = render();
        act(() => { button.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); button.focus(); });
        expect(errors).toEqual([]);
        expect(document.querySelector('[role="tooltip"]')).toBeNull();
        act(() => { button.blur(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true })); button.focus(); });
        expect(document.querySelector('[role="tooltip"]')?.textContent).toBe('字体提示');
        expect(errors).toEqual([]);
        act(() => { button.blur(); button.dispatchEvent(new Event('touchstart', { bubbles: true })); button.focus(); });
        expect(document.querySelector('[role="tooltip"]')).toBeNull();
    });

    it.each([true, false])('支持原生选择器时遵循浏览器focus-visible结果=%s', visible => {
        vi.stubGlobal('CSS', { supports: () => true });
        const button = render();
        const matches = button.matches.bind(button);
        vi.spyOn(button, 'matches').mockImplementation((selector: string) => selector === ':focus-visible' ? visible : matches(selector));
        act(() => button.focus());
        expect(Boolean(document.querySelector('[role="tooltip"]'))).toBe(visible);
        expect(errors).toEqual([]);
    });
});
