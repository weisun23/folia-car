// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { create } from 'zustand';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { markAndroidLibraryMotion, releaseAndroidLibraryMotion, useAndroidCachedCover } from '../../../src/hooks/useAndroidCachedCover';
import { loadCachedOrFetchCover } from '../../../src/services/coverCache';
import { PolaroidCard, type PolaroidCardProps } from '../../../src/library/suites/grid/shared/PolaroidCard';
import { DEFAULT_THEME } from '../../../src/services/baseThemes';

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
const movingOwner = {};
beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => setTimeout(() => callback(performance.now()), 16));
    vi.stubGlobal('cancelAnimationFrame', (id: ReturnType<typeof setTimeout>) => clearTimeout(id));
});
/** 任务完成不再同步补位：先提交 React effect，再显式推进一帧的小批补图。 */
const actFrame = async (callback: () => void | Promise<void>) => {
    await act(async () => { await callback(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(16); });
};
afterEach(async () => {
    act(() => root?.unmount()); root = undefined; document.body.replaceChildren(); settings.setState({ settingsModalState: { isOpen: false } });
    releaseAndroidLibraryMotion(movingOwner);
    await actFrame(() => { finish.forEach(resolve => resolve('blob:cleanup')); });
    platform.android = true; vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals();
});
const Cover = ({ index, paused = false }: { index: number; paused?: boolean }) => React.createElement('img', { 'data-cover': index, src: useAndroidCachedCover(`https://cover.test/${index}.jpg`, true, undefined, paused) });

describe('Android设置封面暂停', () => {
    it('运动中保留已显示图片，在途完成先不写 src，隐藏后释放待交付封面', async () => {
        const revoke = vi.fn(); vi.stubGlobal('URL', class extends URL { static revokeObjectURL = revoke; });
        finish = [];
        vi.mocked(loadCachedOrFetchCover).mockReset().mockImplementation(() => new Promise(resolve => finish.push(resolve)));
        const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
        const render = (paused: boolean) => root!.render(React.createElement(React.Fragment, null,
            ...Array.from({ length: 4 }, (_, index) => React.createElement(Cover, { key: index, index, paused }))));
        await actFrame(() => render(false));
        await actFrame(() => { finish[0]('blob:already-visible'); });
        const loadedImage = host.querySelector('[data-cover="0"]');
        markAndroidLibraryMotion(movingOwner);
        await actFrame(() => { finish[1]('blob:completed-while-moving'); finish[2]('blob:also-completed'); });
        expect(host.querySelector('[data-cover="0"]')).toBe(loadedImage);
        expect(loadedImage?.getAttribute('src')).toBe('blob:already-visible');
        expect(host.querySelector('[data-cover="1"]')?.getAttribute('src')).toBeNull();
        expect(finish).toHaveLength(3);
        await actFrame(() => render(true));
        expect(revoke).toHaveBeenCalledWith('blob:completed-while-moving');
        expect(revoke).toHaveBeenCalledWith('blob:also-completed');
        expect(revoke).not.toHaveBeenCalledWith('blob:already-visible');
        releaseAndroidLibraryMotion(movingOwner);
        await actFrame(() => render(false));
        expect(finish).toHaveLength(5);
        await actFrame(() => { finish[3]('blob:returned-one'); finish[4]('blob:returned-two'); });
        expect(host.querySelector('[data-cover="1"]')?.getAttribute('src')).toBe('blob:returned-one');
        expect(host.querySelector('[data-cover="0"]')).toBe(loadedImage);
        expect(loadedImage?.getAttribute('src')).toBe('blob:already-visible');
    });

    it.each(['data:image/png;base64,AA==', 'blob:original-local'])('本地源 %s 停稳才进入 img，已显示源在再次拖动和返回时保留', async source => {
        const revoke = vi.fn(); vi.stubGlobal('URL', class extends URL { static revokeObjectURL = revoke; });
        finish = []; vi.mocked(loadCachedOrFetchCover).mockReset();
        const LocalCover = ({ paused }: { paused: boolean }) => React.createElement('img', { src: useAndroidCachedCover(source, true, undefined, paused) });
        const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
        markAndroidLibraryMotion(movingOwner);
        await actFrame(() => root!.render(React.createElement(LocalCover, { paused: false })));
        expect(host.querySelector('img')?.getAttribute('src')).toBeNull();
        releaseAndroidLibraryMotion(movingOwner);
        await actFrame(() => {});
        await actFrame(() => {});
        const image = host.querySelector('img');
        expect(image?.getAttribute('src')).toBe(source);
        markAndroidLibraryMotion(movingOwner);
        await actFrame(() => root!.render(React.createElement(LocalCover, { paused: true })));
        await actFrame(() => root!.render(React.createElement(LocalCover, { paused: false })));
        expect(host.querySelector('img')).toBe(image);
        expect(image?.getAttribute('src')).toBe(source);
        expect(loadCachedOrFetchCover).not.toHaveBeenCalled();
        act(() => root!.unmount()); root = undefined;
        expect(revoke).not.toHaveBeenCalledWith(source);
    });

    it.each([false, true])('真实memo卡片只改变paused时停止隐藏队列并保留已加载图片，fullBleed=%s', async fullBleedCover => {
        const revoke = vi.fn(); vi.stubGlobal('URL', class extends URL { static revokeObjectURL = revoke; });
        finish = [];
        vi.mocked(loadCachedOrFetchCover).mockReset().mockImplementation(() => new Promise(resolve => finish.push(resolve)));
        const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
        // item、theme、翻译和全部回调引用保持固定，确保重绘只由 paused 的比较结果决定。
        const sharedProps: Omit<PolaroidCardProps, 'item'> = { theme: DEFAULT_THEME, isDaylight: false, mode: 'collection', t: (key: string) => key, cardWidth: 200, cardHeight: 260, fullBleedCover, onSelect: vi.fn(), onCenter: vi.fn() };
        const items = Array.from({ length: 5 }, (_, index) => ({ id: index, name: `封面 ${index}`, coverUrl: `https://cover.test/memo-${index}.jpg` }));
        const render = (paused: boolean) => root!.render(React.createElement(React.Fragment, null,
            ...items.map(item => React.createElement(PolaroidCard, { ...sharedProps, key: item.id, item, paused }))));
        await actFrame(async () => render(false));
        expect(finish).toHaveLength(2);
        await actFrame(async () => { finish[0]('blob:memo-loaded'); });
        expect(finish).toHaveLength(3);
        const loadedImage = host.querySelector('img[alt="封面 0"]');

        await actFrame(async () => render(true));
        expect(host.querySelector('img[alt="封面 0"]')).toBe(loadedImage);
        expect(loadedImage?.getAttribute('src')).toBe('blob:memo-loaded');
        expect(revoke).not.toHaveBeenCalledWith('blob:memo-loaded');
        await actFrame(async () => { finish[1]('blob:memo-second'); finish[2]('blob:memo-third'); });
        expect(finish).toHaveLength(3);

        await actFrame(async () => render(false));
        expect(finish).toHaveLength(5);
        expect(vi.mocked(loadCachedOrFetchCover).mock.calls.filter(([, url]) => String(url).includes('/memo-0.jpg'))).toHaveLength(1);
        await actFrame(async () => { finish[3]('blob:memo-resume-one'); finish[4]('blob:memo-resume-two'); });
        await actFrame(async () => { finish[5]('blob:memo-resume-three'); finish[6]('blob:memo-resume-four'); });
        expect(host.querySelector('img[alt="封面 0"]')).toBe(loadedImage);
        expect(loadedImage?.getAttribute('src')).toBe('blob:memo-loaded');
    });

    it('pauses only the hidden page queue, keeps loaded image nodes and lets foreground covers continue', async () => {
        const revoke = vi.fn(); vi.stubGlobal('URL', class extends URL { static revokeObjectURL = revoke; });
        finish = [];
        vi.mocked(loadCachedOrFetchCover).mockReset().mockImplementation(() => new Promise(resolve => finish.push(resolve)));
        const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
        const render = (paused: boolean) => root!.render(React.createElement(React.Fragment, null,
            ...Array.from({ length: 5 }, (_, index) => React.createElement(Cover, { key: index, index, paused })),
            React.createElement(Cover, { key: 5, index: 5 })));
        await actFrame(async () => render(false));
        await actFrame(async () => { finish[0]('blob:loaded-cover'); });
        expect(finish).toHaveLength(3);
        const loadedImage = host.querySelector('[data-cover="0"]');

        await actFrame(async () => render(true));
        expect(host.querySelector('[data-cover="0"]')).toBe(loadedImage);
        expect(loadedImage?.getAttribute('src')).toBe('blob:loaded-cover');
        expect(revoke).not.toHaveBeenCalledWith('blob:loaded-cover');
        await actFrame(async () => { finish[1]('blob:second'); finish[2]('blob:third'); });
        expect(finish).toHaveLength(4);
        expect(vi.mocked(loadCachedOrFetchCover).mock.calls.map(([, url]) => url)).toEqual([
            'https://cover.test/0.jpg', 'https://cover.test/1.jpg', 'https://cover.test/2.jpg', 'https://cover.test/5.jpg',
        ]);
        await actFrame(async () => { finish[3]('blob:foreground'); });
        expect(host.querySelector('[data-cover="5"]')?.getAttribute('src')).toBe('blob:foreground');

        await actFrame(async () => render(false));
        expect(loadedImage?.getAttribute('src')).toBe('blob:loaded-cover');
        expect(vi.mocked(loadCachedOrFetchCover).mock.calls.filter(([, url]) => String(url).includes('/0.jpg'))).toHaveLength(1);
        await actFrame(async () => { finish[4]('blob:resume-one'); finish[5]('blob:resume-two'); });
        await actFrame(async () => { finish[6]('blob:resume-three'); finish[7]('blob:resume-four'); });
        expect(host.querySelector('[data-cover="0"]')).toBe(loadedImage);
    });

    it.each([true, false])('Android=%s设置打开暂停待加载队列且保留已经加载的URL，返回继续', async android => {
        platform.android = android;
        const revoke = vi.fn(); vi.stubGlobal('URL', class extends URL { static revokeObjectURL = revoke; });
        finish = [];
        vi.mocked(loadCachedOrFetchCover).mockReset().mockImplementation(() => new Promise(resolve => finish.push(resolve)));
        const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
        await actFrame(async () => root!.render(React.createElement(React.Fragment, null, ...Array.from({ length: 5 }, (_, index) => React.createElement(Cover, { key: index, index })))));
        expect(finish).toHaveLength(2);
        await actFrame(async () => { finish[0]('blob:loaded-cover'); });
        expect(finish).toHaveLength(3);
        expect(host.querySelector('[data-cover="0"]')?.getAttribute('src')).toBe('blob:loaded-cover');
        await actFrame(async () => { settings.setState({ settingsModalState: { isOpen: true } }); });
        expect(host.querySelector('[data-cover="0"]')?.getAttribute('src')).toBe('blob:loaded-cover');
        expect(revoke).not.toHaveBeenCalledWith('blob:loaded-cover');
        await actFrame(async () => { finish[1]('blob:second'); finish[2]('blob:third'); });
        expect(finish).toHaveLength(android ? 3 : 5);
        await actFrame(async () => { settings.setState({ settingsModalState: { isOpen: false } }); });
        expect(finish).toHaveLength(5);
        expect(vi.mocked(loadCachedOrFetchCover).mock.calls.filter(([, url]) => String(url).includes('/0.jpg'))).toHaveLength(1);
        // 返回只补未完成卡片；依次完成仍受两个并发槽约束的剩余请求，避免跨用例遗留队列。
        await actFrame(async () => { finish[3]('blob:fourth'); finish[4]('blob:fifth'); });
        if (android) await actFrame(async () => { finish[5]('blob:sixth'); finish[6]('blob:seventh'); });
        act(() => root!.unmount()); root = undefined;
        expect(revoke).toHaveBeenCalledWith('blob:loaded-cover');
        vi.unstubAllGlobals();
    });
});
