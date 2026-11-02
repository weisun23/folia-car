// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PolaroidCard, type PolaroidCardProps } from '../../../src/library/suites/grid/shared/PolaroidCard';
import { DEFAULT_THEME } from '../../../src/services/baseThemes';

// Android 卡框不得由长歌名、艺人和专辑撑大；真正的浏览器矩形相交检查由墙的验收执行。
const platform = vi.hoisted(() => ({ android: true }));
vi.mock('../../../src/android/nativeBridge', () => ({ isAndroidCar: () => platform.android }));
vi.mock('../../../src/hooks/useAndroidCachedCover', () => ({ useAndroidCachedCover: () => 'blob:cover' }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
afterEach(() => {
    act(() => root?.unmount()); root = undefined; document.body.replaceChildren(); platform.android = true;
    vi.unstubAllGlobals();
});

const renderCard = (fullBleedCover = false, square = false) => {
    const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    const props: PolaroidCardProps = {
        item: { id: 1, name: '很长的中文歌名 Long English title '.repeat(12), description: '很长的艺人 Artist '.repeat(12), rawTrack: { id: 1, name: '歌曲', album: { id: 2, name: '很长的专辑 Album '.repeat(12) }, artists: [], durationMs: 180000 } as any },
        theme: DEFAULT_THEME, isDaylight: false, mode: 'tracks', t: (key: string) => key, cardWidth: 220,
        cardHeight: square ? 220 : 320, fullBleedCover, onSelect: vi.fn(), onCenter: vi.fn(), onAddQueue: vi.fn(),
    };
    act(() => root!.render(React.createElement(PolaroidCard, props)));
    return host;
};

describe('Android 拍立得卡框', () => {
    it.each([false, true])('长文字不会放大固定卡框，fullBleed=%s', fullBleedCover => {
        const card = renderCard(fullBleedCover).firstElementChild as HTMLElement;
        expect(card.style.width).toBe('220px');
        expect(card.style.height).toBe('320px');
        expect(card.style.overflow).toBe('hidden');
        const title = card.querySelector<HTMLElement>('[data-folia-card-title]')!;
        expect(title.style.maxHeight).toBe('18px');
    });

    it.each([true, false])('新旧内核都给空封面明确的正方形尺寸，aspect-ratio=%s', supportsAspectRatio => {
        vi.stubGlobal('CSS', { supports: () => supportsAspectRatio });
        const card = renderCard().firstElementChild as HTMLElement;
        const photo = card.firstElementChild as HTMLElement;
        expect(photo.style.height).toBe('194px');
        expect(photo.style.width).toBe('194px');
    });

    it('平方卡从封面区域留出正文和操作行，保持固定平方外框', () => {
        const card = renderCard(false, true).firstElementChild as HTMLElement;
        expect(card.style.height).toBe('220px');
        expect((card.firstElementChild as HTMLElement).style.height).toBe('94px');
    });

    it('普通Web继续保留长标题的自适应放大和高度', () => {
        platform.android = false;
        const card = renderCard().firstElementChild as HTMLElement;
        expect(Number.parseFloat(card.style.width)).toBeCloseTo(259.6);
        expect(card.style.height).toBe('auto');
        expect(card.style.overflow).toBe('');
    });
});
