// @vitest-environment jsdom
import React, { act } from 'react';
import { readFileSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Toggle } from '../../../src/components/modal/settings/kit/Toggle';
import { NumberField } from '../../../src/components/modal/settings/kit/NumberField';
import { PageHeader } from '../../../src/components/modal/settings/kit/PageHeader';
import { menuHeightOf, optionsPerPage } from '../../../src/components/shared/CustomSelectMenu';
import { CustomSelect } from '../../../src/components/shared/CustomSelect';
import { Button } from '../../../src/components/modal/settings/kit/Button';
import { Segmented } from '../../../src/components/modal/settings/kit/Segmented';
import { Slider } from '../../../src/components/modal/settings/kit/Slider';
import { Play } from 'lucide-react';
import { PanelButton } from '../../../src/components/panelTab/shell/PanelButton';
import { PanelIconButton } from '../../../src/components/panelTab/shell/PanelIconButton';
import { Segments } from '../../../src/components/panelTab/shell/Segments';
import { Stepper } from '../../../src/components/panelTab/shell/Stepper';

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
afterEach(() => {
    act(() => root?.unmount()); root = undefined; document.body.replaceChildren(); platform.android = true;
    document.documentElement.removeAttribute('data-folia-car');
    document.head.querySelector('[data-car-controls-test]')?.remove();
});

/** 使用实际车机CSS检验控件是否接入48px规则，不由测试伪造触控尺寸。 */
const renderCarControl = (element: React.ReactElement) => {
    document.documentElement.setAttribute('data-folia-car', 'true');
    const style = document.createElement('style');
    style.dataset.carControlsTest = 'true';
    style.textContent = readFileSync('src/android/car.css', 'utf8');
    document.head.append(style);
    return render(React.createElement('div', { className: 'st-window' }, element));
};

describe('Android设置控件', () => {
    it('播放详情按钮和图标外框48px，保留图标尺寸与点击', () => {
        const onClick = vi.fn();
        const host = renderCarControl(React.createElement(React.Fragment, null,
            React.createElement(PanelButton, { onClick, icon: Play, children: '预览' }),
            React.createElement(PanelIconButton, { label: '播放', size: 's', onClick, children: React.createElement(Play, { size: 14 }) })));
        for (const button of host.querySelectorAll('button')) {
            expect(getComputedStyle(button).minWidth).toBe('48px');
            expect(getComputedStyle(button).minHeight).toBe('48px');
            act(() => button.click());
        }
        expect([...host.querySelectorAll('svg')].every(icon => icon.getAttribute('width') === '14')).toBe(true);
        expect(onClick).toHaveBeenCalledTimes(2);
    });

    it('播放详情页签容器预留52px，图标Tooltip外框与选项各自48px避免重叠', () => {
        const onChange = vi.fn();
        const host = renderCarControl(React.createElement(Segments, { value: 'a', onChange,
            options: [{ value: 'a', label: '甲', iconOnly: true }, { value: 'b', label: '乙' }] }));
        const group = host.querySelector('[role="group"]')!;
        expect(getComputedStyle(group).height).toBe('52px');
        for (const wrapper of group.children) expect(getComputedStyle(wrapper).minWidth).toBe('48px');
        for (const button of group.querySelectorAll('button')) expect(getComputedStyle(button).minHeight).toBe('48px');
        act(() => group.querySelectorAll('button')[1].click());
        expect(onChange).toHaveBeenCalledWith('b');
    });

    it('歌词校准步进器为176px外框，两按钮各48px并保留数字与原步进量', () => {
        const onChange = vi.fn();
        const host = renderCarControl(React.createElement(Stepper, { value: 1250, step: 50, unit: 'ms', signed: true, label: '歌词校准', onChange }));
        const wrapper = host.querySelector('.st-window > span')! as HTMLElement;
        expect(wrapper.style.width).toBe('176px');
        expect(wrapper.style.height).toBe('48px');
        const input = host.querySelector('input')!;
        expect(input.value).toBe('+1250');
        expect(input.style.flex).toBe('1 1 0%');
        const buttons = [...host.querySelectorAll('button')];
        for (const button of buttons) expect(button.style.width).toBe('48px');
        act(() => buttons[1].click());
        expect(onChange).toHaveBeenCalledWith(1300);
    });

    it('普通Web播放详情保留原步进器尺寸与分段容器高度', () => {
        platform.android = false;
        const host = renderCarControl(React.createElement(React.Fragment, null,
            React.createElement(Stepper, { value: 0, step: 50, label: '歌词校准', onChange: vi.fn() }),
            React.createElement(Segments, { value: 'a', options: [{ value: 'a', label: '甲' }], onChange: vi.fn() })));
        document.documentElement.removeAttribute('data-folia-car');
        const input = host.querySelector('input')!;
        expect((input.parentElement as HTMLElement).style.width).toBe('');
        expect(input.style.flex).toBe('');
        expect(host.querySelector('button')!.style.width).toBe('');
        expect(getComputedStyle(host.querySelector('[data-car-panel-segments]')!).height).not.toBe('52px');
    });

    it('图标按钮与分段选项各自接入48px外框，保留图标和选项取值', () => {
        const onClick = vi.fn();
        const onChange = vi.fn();
        const host = renderCarControl(React.createElement(React.Fragment, null,
            React.createElement(Button, { icon: Play, tip: '预览', onClick }),
            React.createElement(Segmented, { value: 'a', options: [{ value: 'a', label: '甲' }, { value: 'b', label: '乙' }], onChange })));
        const buttons = [...host.querySelectorAll('button')];
        expect(buttons).toHaveLength(3);
        for (const button of buttons) {
            expect(getComputedStyle(button).minWidth).toBe('48px');
            expect(getComputedStyle(button).minHeight).toBe('48px');
        }
        expect(host.querySelector('svg')?.getAttribute('width')).toBe('14');
        act(() => { buttons[0].click(); buttons[2].click(); });
        expect(onClick).toHaveBeenCalledOnce();
        expect(onChange).toHaveBeenCalledWith('b');
    });

    it.each([false, true])('range触控48px且标签置于输入下方，不覆盖拖动区（stacked=%s）', stacked => {
        const onChange = vi.fn();
        const host = renderCarControl(React.createElement(Slider, { value: 0.5, min: 0, max: 1, step: 0.1, format: String,
            marks: [{ value: 0.5, label: '中' }], stacked, onChange }));
        const input = host.querySelector('input')!;
        expect(getComputedStyle(input).minHeight).toBe('48px');
        const mark = host.querySelector('button')!;
        const presets = input.nextElementSibling;
        expect(presets?.classList.contains('flex-wrap')).toBe(true);
        expect(presets?.contains(mark)).toBe(true);
        expect(mark.closest('[aria-hidden]')).toBeNull();
        expect(getComputedStyle(mark).minWidth).toBe('48px');
        expect(getComputedStyle(mark).minHeight).toBe('48px');
        expect(input.previousElementSibling?.firstElementChild?.getAttribute('style')).toContain('top: 28px');
        expect(input.className).toContain('[&::-webkit-slider-runnable-track]:h-1');
        expect(input.className).toContain('[&::-webkit-slider-thumb]:h-4');
        act(() => mark.click());
        expect(document.activeElement).toBe(input);
        expect(onChange).not.toHaveBeenCalled();
    });

    it('Native密集预设全部保留独立48px按钮，点击仍设置原值并聚焦range', () => {
        const onChange = vi.fn();
        const host = renderCarControl(React.createElement(Slider, { value: 0.9, min: 0.85, max: 1.4, step: 0.05, format: String,
            marks: [{ value: 0.9, label: '90%' }, { value: 1, label: '100%' }, { value: 1.1, label: '110%' }, { value: 1.25, label: '125%' }], onChange }));
        const input = host.querySelector('input')!;
        const buttons = [...host.querySelectorAll('button')];
        expect(buttons.map(button => button.textContent)).toEqual(['90%', '100%', '110%', '125%']);
        for (const button of buttons) expect(getComputedStyle(button).minWidth).toBe('48px');
        act(() => buttons[3].click());
        expect(onChange).toHaveBeenCalledWith(1.25);
        expect(document.activeElement).toBe(input);
    });

    it('禁用Native滑块时预设按钮也不能修改取值', () => {
        const onChange = vi.fn();
        const host = renderCarControl(React.createElement(Slider, { value: 0, min: 0, max: 1, step: 0.1, format: String,
            marks: [{ value: 1, label: '强' }], disabled: true, onChange }));
        const button = host.querySelector('button')!;
        expect(button.disabled).toBe(true);
        act(() => button.click());
        expect(onChange).not.toHaveBeenCalled();
    });

    it('普通Web不应用48px规则，滑块保留原绝对刻度标签和20px输入类', () => {
        platform.android = false;
        const host = renderCarControl(React.createElement(Slider, { value: 0.5, min: 0, max: 1, format: String,
            marks: [{ value: 1, label: '强' }], onChange: vi.fn() }));
        document.documentElement.removeAttribute('data-folia-car');
        const input = host.querySelector('input')!;
        const mark = host.querySelector('button')!;
        expect(getComputedStyle(input).minHeight).not.toBe('48px');
        expect(input.className).toContain('h-5');
        expect(mark.closest('[aria-hidden]')).not.toBeNull();
        expect(mark.style.top).toBe('');
        expect(input.nextElementSibling).toBeNull();
    });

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
        const onClose = vi.fn();
        const host = renderCarControl(React.createElement(PageHeader, { title: '显示', contents: [{ id: 'a', label: '分组甲' }, { id: 'b', label: '分组乙' }],
            activeId: 'a', onSelect: vi.fn(), closeLabel: '返回', onClose }));
        expect(host.textContent).toContain('显示');
        expect(host.textContent).not.toContain('分组甲');
        const back = host.querySelector('button')!;
        expect(back.getAttribute('aria-label')).toBe('返回');
        expect(back.querySelector('.lucide-arrow-left')).not.toBeNull();
        expect(getComputedStyle(back).minWidth).toBe('48px');
        expect(getComputedStyle(back).minHeight).toBe('48px');
        expect(back.style.order).toBe('-1');
        act(() => back.click());
        expect(onClose).toHaveBeenCalledOnce();
    });
});
