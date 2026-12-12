import { describe, expect, it } from 'vitest';
import type { ReactElement } from 'react';
import { motionValue } from 'framer-motion';
import monet from '@/components/visualizer/backgrounds/monet/entry';
import nomand from '@/components/visualizer/backgrounds/nomand/entry';
import type { VisualizerBackgroundRenderProps } from '@/components/visualizer/backgrounds/definition';
import { getSizedCoverUrl } from '@/utils/coverUrl';
import { DEFAULT_THEME } from '@/services/baseThemes';

// 莫奈和漫游的全屏图与切歌判断共用原图，保留本地缓存与上传背景。

const QQ = 'https://y.gtimg.cn/music/photo_new/T002M000album-mid.jpg?max_age=2592000';
const NETEASE = 'https://p1.music.126.net/abc/109951.jpg';

const props = (coverUrl: string | null | undefined): VisualizerBackgroundRenderProps => ({
    config: {},
    theme: DEFAULT_THEME,
    isDaylight: false,
    coverUrl,
    audioPower: motionValue(0),
    audioBands: { bass: motionValue(0), lowMid: motionValue(0), mid: motionValue(0), vocal: motionValue(0), treble: motionValue(0) },
    staticMode: false,
    paused: false,
});

describe.each([['monet', monet], ['nomand', nomand]] as const)('%s background cover', (_name, entry) => {
    it.each([QQ, NETEASE])('绘制时将共用背景的 1024 档还原为 %s', original => {
        const backdrop = getSizedCoverUrl(original, 1024);
        expect(backdrop).not.toBe(original);
        expect(entry.song?.(props(backdrop))).toEqual([original]);
        const element = entry.render(props(backdrop)) as ReactElement<{ coverUrl?: string | null }>;
        expect(element.props.coverUrl).toBe(original);
    });

    it.each(['blob:https://localhost/cache', 'https://p1.music.126.net/abc/1.jpg?param=240y240&signature=test'])(
        '缓存与签名地址原样保留 %s', url => {
            expect(entry.song?.(props(url))).toEqual([url]);
            const element = entry.render(props(url)) as ReactElement<{ coverUrl?: string | null }>;
            expect(element.props.coverUrl).toBe(url);
        },
    );

    it('没有封面仍能使用上传图片', () => {
        expect(entry.song?.(props(undefined))).toEqual([null]);
        const element = entry.render(props(null)) as ReactElement<{ coverUrl?: string | null }>;
        expect(element.props.coverUrl).toBeNull();
        const customImage = { id: 'uploaded', url: 'blob:https://localhost/uploaded', name: '上传背景' };
        expect(entry.song?.({ ...props(null), config: { customImage } })).toEqual([customImage.url]);
    });
});
