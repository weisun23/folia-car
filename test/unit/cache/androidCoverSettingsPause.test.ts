// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { create } from 'zustand';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useAndroidCachedCover } from '../../../src/hooks/useAndroidCachedCover';
import { loadCachedOrFetchCover } from '../../../src/services/coverCache';

// 设置盖住图库时撤销待启动封面，不卸载卡片或丢弃已解码的封面。
const platform = vi.hoisted(() => ({ android: true }));
const settings = create(() => ({ settingsModalState: { isOpen: false } }));
vi.mock('../../../src/android/nativeBridge', () => ({ isAndroidCar: () => platform.android }));
vi.mock('../../../src/stores/useSettingsModalStore', () => ({ useSettingsModalStore: (...args: Parameters<typeof settings>) => settings(...args) }));
vi.mock('../../../src/services/coverCache', () => ({ loadCachedOrFetchCover: vi.fn() }));
vi.mock('../../../src/services/onlineMusic/resourceCache', () => ({ getCachedSongCoverUrl: vi.fn().mockResolvedValue(null) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
let finish: Array<(url: string) => void> = [];
afterEach(async () => {
    act(() => root?.unmount()); root = undefined; document.body.replaceChildren(); settings.setState({ settingsModalState: { isOpen: false } });
    await act(async () => { finish.forEach(resolve => resolve('blob:cleanup')); });
    platform.android = true; vi.restoreAllMocks(); vi.unstubAllGlobals();
});
const Cover = ({ index, paused = false }: { index: number; paused?: boolean }) => React.createElement('img', { 'data-cover': index, src: useAndroidCachedCover(`https://cover.test/${index}.jpg`, true, undefined, paused) });

describe('Android设置封面暂停', () => {
    it('pauses only the hidden page queue, keeps loaded image nodes and lets foreground covers continue', async () => {
        const revoke = vi.fn(); vi.stubGlobal('URL', class extends URL { static revokeObjectURL = revoke; });
        finish = [];
        vi.mocked(loadCachedOrFetchCover).mockReset().mockImplementation(() => new Promise(resolve => finish.push(resolve)));
        const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
        const render = (paused: boolean) => root!.render(React.createElement(React.Fragment, null,
            ...Array.from({ length: 5 }, (_, index) => React.createElement(Cover, { key: index, index, paused })),
            React.createElement(Cover, { key: 5, index: 5 })));
        await act(async () => render(false));
        await act(async () => { finish[0]('blob:loaded-cover'); });
        expect(finish).toHaveLength(3);
        const loadedImage = host.querySelector('[data-cover="0"]');

        await act(async () => render(true));
        expect(host.querySelector('[data-cover="0"]')).toBe(loadedImage);
        expect(loadedImage?.getAttribute('src')).toBe('blob:loaded-cover');
        expect(revoke).not.toHaveBeenCalledWith('blob:loaded-cover');
        await act(async () => { finish[1]('blob:second'); finish[2]('blob:third'); });
        expect(finish).toHaveLength(4);
        expect(vi.mocked(loadCachedOrFetchCover).mock.calls.map(([, url]) => url)).toEqual([
            'https://cover.test/0.jpg', 'https://cover.test/1.jpg', 'https://cover.test/2.jpg', 'https://cover.test/5.jpg',
        ]);
        await act(async () => { finish[3]('blob:foreground'); });
        expect(host.querySelector('[data-cover="5"]')?.getAttribute('src')).toBe('blob:foreground');

        await act(async () => render(false));
        expect(loadedImage?.getAttribute('src')).toBe('blob:loaded-cover');
        expect(vi.mocked(loadCachedOrFetchCover).mock.calls.filter(([, url]) => String(url).includes('/0.jpg'))).toHaveLength(1);
        await act(async () => { finish[4]('blob:resume-one'); finish[5]('blob:resume-two'); });
        await act(async () => { finish[6]('blob:resume-three'); finish[7]('blob:resume-four'); });
        expect(host.querySelector('[data-cover="0"]')).toBe(loadedImage);
    });

    it.each([true, false])('Android=%s设置打开暂停待加载队列且保留已经加载的URL，返回继续', async android => {
        platform.android = android;
        const revoke = vi.fn(); vi.stubGlobal('URL', class extends URL { static revokeObjectURL = revoke; });
        finish = [];
        vi.mocked(loadCachedOrFetchCover).mockReset().mockImplementation(() => new Promise(resolve => finish.push(resolve)));
        const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
        await act(async () => root!.render(React.createElement(React.Fragment, null, ...Array.from({ length: 5 }, (_, index) => React.createElement(Cover, { key: index, index })))));
        expect(finish).toHaveLength(2);
        await act(async () => { finish[0]('blob:loaded-cover'); });
        expect(finish).toHaveLength(3);
        expect(host.querySelector('[data-cover="0"]')?.getAttribute('src')).toBe('blob:loaded-cover');
        await act(async () => { settings.setState({ settingsModalState: { isOpen: true } }); });
        expect(host.querySelector('[data-cover="0"]')?.getAttribute('src')).toBe('blob:loaded-cover');
        expect(revoke).not.toHaveBeenCalledWith('blob:loaded-cover');
        await act(async () => { finish[1]('blob:second'); finish[2]('blob:third'); });
        expect(finish).toHaveLength(android ? 3 : 5);
        await act(async () => { settings.setState({ settingsModalState: { isOpen: false } }); });
        expect(finish).toHaveLength(5);
        expect(vi.mocked(loadCachedOrFetchCover).mock.calls.filter(([, url]) => String(url).includes('/0.jpg'))).toHaveLength(1);
        // 返回只补未完成卡片；依次完成仍受两个并发槽约束的剩余请求，避免跨用例遗留队列。
        await act(async () => { finish[3]('blob:fourth'); finish[4]('blob:fifth'); });
        if (android) await act(async () => { finish[5]('blob:sixth'); finish[6]('blob:seventh'); });
        act(() => root!.unmount()); root = undefined;
        expect(revoke).toHaveBeenCalledWith('blob:loaded-cover');
        vi.unstubAllGlobals();
    });
});
