// @vitest-environment jsdom
import React, { act, Profiler } from 'react';
import { createRoot } from 'react-dom/client';
import { motionValue } from 'framer-motion';
import { expect, it, vi } from 'vitest';
import NowPlayingToast from '@/components/app/overlays/NowPlayingToast';

// 用真实进度信号检查预告进出边界，也检查连续播放不重复渲染卡片。
vi.mock('react-i18next', async load => ({ ...await load<object>(), useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/hooks/usePlayerBottomBarBottomPx', () => ({ usePlayerBottomBarBottomPx: () => motionValue(0) }));
vi.mock('@/components/app/overlays/now-playing-toast/useNowPlayingCardPosition', () => ({
    useNowPlayingCardPosition: () => ({ style: {} }),
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('曲末五秒只刷新预告卡，回退、曲终和换歌后恢复当前歌曲', () => {
    const host = document.createElement('div');
    const root = createRoot(host);
    const currentTime = motionValue(0);
    const commit = vi.fn();
    const song = { title: '当前曲目', coverUrl: null, artist: '演唱者' };
    const nextUp = { ...song, title: '即将播放' };
    const draw = (duration: number) => act(() => root.render(React.createElement(Profiler, { id: 'toast', onRender: commit },
        React.createElement(NowPlayingToast, { song, nextUp, currentTime, duration, trackKey: 'first', isDaylight: true, mode: 'always' }))));
    try {
        draw(180);
        commit.mockClear();
        for (let t = 1; t < 175; t++) act(() => currentTime.set(t));
        expect(commit).not.toHaveBeenCalled();
        act(() => currentTime.set(175));
        expect(host.textContent).toContain('即将播放');
        act(() => currentTime.set(166));
        expect(host.textContent).toContain('当前曲目');
        act(() => currentTime.set(179));
        draw(230);
        expect(host.textContent).toContain('当前曲目');
        act(() => currentTime.set(225));
        expect(host.textContent).toContain('即将播放');
        act(() => currentTime.set(230));
        expect(host.textContent).toContain('当前曲目');
    } finally {
        act(() => root.unmount());
    }
});
