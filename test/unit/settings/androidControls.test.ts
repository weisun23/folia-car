// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Toggle } from '../../../src/components/modal/settings/kit/Toggle';
import { NumberField } from '../../../src/components/modal/settings/kit/NumberField';
import { PageHeader } from '../../../src/components/modal/settings/kit/PageHeader';
import { menuHeightOf, optionsPerPage } from '../../../src/components/shared/CustomSelectMenu';
import { CustomSelect } from '../../../src/components/shared/CustomSelect';

const platform = vi.hoisted(() => ({ android: true }));
vi.mock('../../../src/android/nativeBridge', () => ({ isAndroidCar: () => platform.android }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
const render = (element: React.ReactElement) => {
    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    act(() => root!.render(element));
    return host;
};
afterEach(() => { act(() => root?.unmount()); root = undefined; document.body.replaceChildren(); platform.android = true; });

describe('Android设置控件', () => {
    it('原生compact选择器触发按钮具有独立48px触控高度', () => {
        const host = render(React.createElement(CustomSelect, { compact: true, value: 'a', onChange: vi.fn(), options: [{ value: 'a', label: '选项A' }] }));
        const trigger = host.querySelector<HTMLButtonElement>('[role="combobox"]')!;
        expect(trigger.style.height).toBe('48px');
        expect(trigger.style.minHeight).toBe('48px');
        expect(trigger.style.backgroundColor).toContain('--st-fill');
    });

    it('非原生compact选择器保留官方32px高度类和原有inline样式', () => {
        platform.android = false;
        const host = render(React.createElement(CustomSelect, { compact: true, value: 'a', onChange: vi.fn(), options: [{ value: 'a', label: '选项A' }] }));
        const trigger = host.querySelector<HTMLButtonElement>('[role="combobox"]')!;
        expect(trigger.className).toContain('h-8');
        expect(trigger.style.height).toBe('');
        expect(trigger.style.minHeight).toBe('');
        expect(trigger.style.backgroundColor).toBe('');
    });

    it('开关点击区域独立于轨道，原生旋钮以transform移动', () => {
        const onChange = vi.fn();
        const host = render(React.createElement(Toggle, { checked: true, onChange }));
        const button = host.querySelector('button')!;
        expect(button.style.minWidth).toBe('48px');
        expect(button.style.minHeight).toBe('48px');
        expect(host.querySelector<HTMLElement>('[data-toggle-knob]')!.style.transform).toBe('translateX(16px)');
        act(() => button.click());
        expect(onChange).toHaveBeenCalledWith(false);
    });

    it('数字步进器的外框与两个按钮各自容纳48px且取值可读', () => {
        const onChange = vi.fn();
        const host = render(React.createElement(NumberField, { value: 0.7, onChange, min: 0, max: 2, step: 0.1 }));
        const input = host.querySelector('input')!;
        expect(input.value).toBe('0.7');
        expect(host.querySelector('span')!.style.width).toBe('176px');
        const buttons = [...host.querySelectorAll('button')];
        expect(buttons.every(button => button.style.width === '48px')).toBe(true);
        act(() => buttons[1].click());
        expect(onChange).toHaveBeenCalledWith(0.8);
    });

    it('原生菜单定位和虚拟列表使用同一48px行高，普通Web保持原尺寸', () => {
        expect(menuHeightOf(3, true)).toBe(158);
        expect(optionsPerPage(158, true)).toBe(3);
        platform.android = false;
        expect(menuHeightOf(3, true)).toBe(104);
    });

    it('Android保留标题但不重复绘制页内分组导航', () => {
        const host = render(React.createElement(PageHeader, { title: '显示', contents: [{ id: 'a', label: '分组甲' }, { id: 'b', label: '分组乙' }],
            activeId: 'a', onSelect: vi.fn(), closeLabel: '关闭', onClose: vi.fn() }));
        expect(host.textContent).toContain('显示');
        expect(host.textContent).not.toContain('分组甲');
    });
});
