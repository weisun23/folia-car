// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SongHeader from '../../../src/components/panelTab/shell/SongHeader';

// 旧WebView必须由已有内容测量给出有效像素高度，不能让绝对定位的封面折叠为0。
const fixture = vi.hoisted(() => ({ native: true, modern: false, dvh: true, width: 328, height: 126 }));
vi.mock('../../../src/android/nativeBridge', () => ({ isAndroidCar: () => fixture.native }));
vi.mock('../../../src/components/panelTab/shell/useMeasuredSize', () => ({ useMeasuredSize: () => ({ width: fixture.width, height: fixture.height }) }));
vi.mock('../../../src/services/onlineMusic/songMetadata', () => ({ getProviderSongMetadata: () => ({ artists: [] }) }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
afterEach(() => {
    act(() => root?.unmount()); root = undefined; document.body.replaceChildren(); vi.unstubAllGlobals();
    fixture.native = true; fixture.modern = false; fixture.dvh = true; fixture.width = 328; fixture.height = 126;
});

const render = (isBig = true) => {
    vi.stubGlobal('CSS', { supports: (_property: string, value: string) => fixture.modern && (value !== '100dvh' || fixture.dvh) });
    const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    act(() => root!.render(React.createElement(SongHeader, { isBig, currentSong: null, coverUrl: null,
        like: { isLiked: false, disabled: false, onLike: vi.fn() }, onShowCover: vi.fn(), children: React.createElement('div', null, '歌曲操作'),
    })));
    return { header: host.querySelector<HTMLElement>('header')!, cover: host.querySelector<HTMLElement>('header > div')! };
};

describe('旧核播放详情封面高度', () => {
    it.each([
        [328, 126, '336px', '476px'],
        [240, 180, '248px', '442px'],
        [0, 0, '96px', '110px'],
    ] as const)('Native旧核沿用测量%d×%d提供非零封面与头部高度', (width, height, coverHeight, headerHeight) => {
        fixture.width = width; fixture.height = height;
        const { header, cover } = render();
        expect(cover.style.height).toBe(coverHeight);
        expect(header.style.height).toBe(headerHeight);
    });

    it.each([[true, true], [false, false]])('Native=%s、现代能力=%s时保留原clamp布局', (native, modern) => {
        fixture.native = native; fixture.modern = modern;
        const { header, cover } = render();
        expect(cover.style.height).toContain('clamp(');
        expect(cover.style.height).toContain('100cqw');
        expect(header.style.height).toContain('var(--pn-room)');
    });

    it('支持clamp与cqw但不支持pn-room中的dvh时仍提供像素高度', () => {
        fixture.modern = true; fixture.dvh = false;
        const { header, cover } = render();
        expect(cover.style.height).toBe('336px');
        expect(header.style.height).toBe('476px');
    });

    it('旧核非封面页仍保留48px折叠行', () => {
        const { header, cover } = render(false);
        expect(header.style.height).toBe('48px');
        expect(cover.style.height).toBe('48px');
    });
});
