// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RecommendationPreferences } from '@/components/app/home/RecommendationPreferences';
import { useOnlineProviderAccountStore } from '@/stores/useOnlineProviderAccountStore';
import i18n from '@/i18n/config';

// 在真实面板里点选和提交，模拟的只是 Omni 的远端读写，不使用账号凭据。
const api = vi.hoisted(() => ({
    canEditRecommendationPreferences: vi.fn(() => true),
    getRecommendationPreferences: vi.fn(),
    saveRecommendationPreferences: vi.fn(),
}));
vi.mock('@/services/onlineMusic/omni', () => ({ omni: api }));
let root: Root;
const account = useOnlineProviderAccountStore.getState();
const button = (key: string) => Array.from(document.querySelectorAll('button'))
    .find(item => item.textContent === key || item.getAttribute('aria-label') === key)!;
const click = async (key: string) => act(async () => { button(key).click(); });
const render = async () => act(async () => { root.render(React.createElement(RecommendationPreferences, { providerId: 'sample' })); });

beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.clearAllMocks();
    await i18n.changeLanguage('zh-CN');
    api.getRecommendationPreferences.mockResolvedValue([
        { kind: 'choice', key: 'familiarity', label: '熟悉度', value: 50, defaultValue: 50,
            options: [{ value: 25, label: '探索' }, { value: 50, label: '保持' }, { value: 75, label: '熟悉' }] },
        { kind: 'ratio', key: 'ratio', label: '比例', value: 63, defaultValue: 50, min: 1, max: 99, snapWithin: 4 },
    ]);
    account.setActiveProviderId('sample');
    account.updateAccount('sample', { user: { id: 'demo', nickname: '示例' } });
    root = createRoot(document.body.appendChild(document.createElement('div')));
});

afterEach(() => {
    act(() => root.unmount());
    document.body.replaceChildren();
    useOnlineProviderAccountStore.setState({ accounts: {} });
    vi.unstubAllGlobals();
});

it('仅在打开时读取偏好，仅提交改动，未核实时要求重新读取', async () => {
    api.saveRecommendationPreferences.mockResolvedValue({ confirmed: false });
    await render();
    expect(api.getRecommendationPreferences).not.toHaveBeenCalled();
    await click('音乐偏好');
    expect(button('保存').disabled).toBe(true);
    await click('探索');
    await click('保存');
    expect(api.saveRecommendationPreferences).toHaveBeenCalledExactlyOnceWith('sample', 'demo', { familiarity: 25 });
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('无法确认');
    await click('重新读取');
    expect(api.getRecommendationPreferences).toHaveBeenCalledTimes(2);
    expect(button('保存').disabled).toBe(true);
});

it('恢复默认只改草稿，保存后切换账号丢弃面板', async () => {
    api.saveRecommendationPreferences.mockResolvedValue({ confirmed: true });
    await render();
    await click('音乐偏好');
    await click('恢复默认');
    expect(api.saveRecommendationPreferences).not.toHaveBeenCalled();
    await click('保存');
    expect(api.saveRecommendationPreferences).toHaveBeenCalledExactlyOnceWith('sample', 'demo', { ratio: 50 });
    expect(document.body.textContent).toContain('已保存');
    act(() => account.updateAccount('sample', { user: { id: 'other', nickname: '其他' } }));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(api.getRecommendationPreferences).toHaveBeenCalledTimes(1);
});

it('比例接近中点时允许逐步微调，提交并确认后才归到默认值', async () => {
    api.saveRecommendationPreferences.mockResolvedValue({ confirmed: true });
    await render();
    await click('音乐偏好');
    const slider = document.querySelector<HTMLInputElement>('input[type="range"]')!;
    act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(slider, '53');
        slider.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(slider.value).toBe('53');
    await click('保存');
    expect(api.saveRecommendationPreferences).toHaveBeenCalledExactlyOnceWith('sample', 'demo', { ratio: 50 });
    expect(slider.value).toBe('50');
});

it('未登录和不支持的平台不显示偏好按钮', async () => {
    account.clearAccount('sample');
    await render();
    expect(button('音乐偏好')).toBeUndefined();
    api.canEditRecommendationPreferences.mockReturnValueOnce(false);
    act(() => account.updateAccount('sample', { user: { id: 'demo', nickname: '示例' } }));
    expect(button('音乐偏好')).toBeUndefined();
});
