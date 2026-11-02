import React from 'react';
import { Capacitor } from '@capacitor/core';
import GridMap from '../../src/library/suites/grid/directory/GridMap';
import GridView from '../../src/library/suites/grid/collection/GridView';
import { DEFAULT_THEME } from '../../src/services/baseThemes';
import { createStaticCollectionResource } from '../../src/library/core/collection/resource/staticCollectionResource.service';
import { installGlobalVisualizerFrameRateLimiter, restoreGlobalVisualizerFrameRateLimiter } from '../../src/utils/frameRateLimiter';
import type { ProbeDefinition } from './definition';

// 真实 Android 墙的可重复拖动探针：固定数据与已解码图片，排除网络和播放器成本。
const cover = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#205070"/><circle cx="128" cy="128" r="80" fill="#f0ae68"/></svg>')}`;
const longNames = new URLSearchParams(window.location.search).has('long');
const items = Array.from({ length: 3000 }, (_, index) => ({ id: String(index), name: longNames ? `${index % 2 ? '很长的中文歌曲与歌单标题用于确认自适应卡片完整保留且不新增遮挡'.repeat(4) : 'A very long English playlist and song name for checking the dynamically enlarged polaroid card '.repeat(3)} ${index}` : `收藏 ${index}`, type: 'playlist' as const, coverUrl: cover, description: '固定性能测量数据' }));
const tracks = items.map((item, index) => ({ id: index, name: item.name, duration: 180000, artists: [{ id: 1, name: '歌手' }], album: { id: 1, name: '专辑', coverUrl: cover }, coverUrl: cover })) as never;
const resource = createStaticCollectionResource('probe:android-wall', tracks);
const noop = () => {};

const AndroidWallPerfProbe = () => {
    const [kind, setKind] = React.useState('directory');
    const [active, setActive] = React.useState(true);
    const [ready, setReady] = React.useState(false);
    React.useEffect(() => {
        const originalNative = Capacitor.isNativePlatform;
        const originalPlatform = Capacitor.getPlatform;
        Capacitor.isNativePlatform = () => true;
        Capacitor.getPlatform = () => 'android';
        document.documentElement.dataset.foliaCar = 'true';
        document.documentElement.style.setProperty('--car-player-room', '0px', 'important');
        document.documentElement.style.setProperty('--car-nav-width', '0px', 'important');
        document.documentElement.style.setProperty('--car-nav-height', '0px', 'important');
        installGlobalVisualizerFrameRateLimiter(30);
        setReady(true);
        return () => {
            Capacitor.isNativePlatform = originalNative;
            Capacitor.getPlatform = originalPlatform;
            delete document.documentElement.dataset.foliaCar;
            restoreGlobalVisualizerFrameRateLimiter();
        };
    }, []);
    return <div>
        <div style={{ position: 'fixed', top: 0, right: 0, zIndex: 999 }}>
            <button data-perf-directory onClick={() => setKind('directory')}>目录</button>
            <button data-perf-collection onClick={() => setKind('collection')}>歌曲</button>
            <button data-perf-pause onClick={() => setActive(value => !value)}>暂停</button>
        </div>
        {ready && (kind === 'directory'
            ? <GridMap embedded title="性能目录" items={items} onBack={noop} onSelectCollection={noop} theme={DEFAULT_THEME} isDaylight={false} isInteractive={active} />
            : <GridView title="性能歌曲" mode="tracks" resource={resource} onBack={noop} onDone={noop} theme={DEFAULT_THEME} isDaylight={false} isInteractive={active} />)}
    </div>;
};

export default { id: 'androidWallPerf', title: 'Android 四向墙拖动性能', description: '3000 条固定数据、真实卡片、30fps 歌词设置，供相同条件前后对照。', Component: AndroidWallPerfProbe } satisfies ProbeDefinition;
