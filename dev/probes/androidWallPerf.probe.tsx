import React from 'react';
import { Capacitor } from '@capacitor/core';
import GridMap from '../../src/library/suites/grid/directory/GridMap';
import GridView from '../../src/library/suites/grid/collection/GridView';
import { DEFAULT_THEME } from '../../src/services/baseThemes';
import { createStaticCollectionResource } from '../../src/library/core/collection/resource/staticCollectionResource.service';
import { createCollectionMutationController } from '../../src/library/core/collection/mutations/collectionMutations.service';
import { installGlobalVisualizerFrameRateLimiter, restoreGlobalVisualizerFrameRateLimiter } from '../../src/utils/frameRateLimiter';
import type { ProbeDefinition } from './definition';

// 真实 Android 墙的可重复拖动探针：固定数据与已解码图片，排除网络和播放器成本。
const cover = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#205070"/><circle cx="128" cy="128" r="80" fill="#f0ae68"/></svg>')}`;
const longNames = new URLSearchParams(window.location.search).has('long');
const profileReact = new URLSearchParams(window.location.search).has('react-profile');
const surfaceTest = new URLSearchParams(window.location.search).has('surface-test');
const cascadeTest = new URLSearchParams(window.location.search).has('cascade-test');
const longDetail = '很长的中文艺人专辑及说明用于核验截断与卡片边界 Long English artist album and description for card boundary verification '.repeat(6);
const items = Array.from({ length: 3000 }, (_, index) => ({ id: String(index), name: longNames ? `${index % 2 ? '很长的中文歌曲与歌单标题用于确认自适应卡片完整保留且不新增遮挡'.repeat(4) : 'A very long English playlist and song name for checking the dynamically enlarged polaroid card '.repeat(3)} ${index}` : `收藏 ${index}`, type: 'playlist' as const, coverUrl: cover, description: longNames ? longDetail : '固定性能测量数据' }));
const tracks = items.map((item, index) => ({ id: index, name: item.name, duration: 180000, artists: [{ id: 1, name: longNames ? `艺人 ${longDetail}` : '歌手' }], album: { id: 1, name: longNames ? `专辑 ${longDetail}` : '专辑', coverUrl: cover }, coverUrl: cover, ...(longNames ? { description: longDetail } : {}) })) as never;
const resource = createStaticCollectionResource('probe:android-wall', tracks);
const noop = () => {};
// 平面卡片编辑回归走真实变更控制器与内存资源；来源端口仅计数，绝不接触用户歌单。
const surfaceTracks = items.slice(0, 3).map((item, index) => ({ id: `local-${index}`, name: item.name, artists: [], album: { id: 1, name: '专辑' }, durationMs: 180000, coverUrl: cover, isLocal: true, localRef: { songId: String(index) }, sourceRef: { kind: 'local' as const, mediaId: String(index) } }));
const surfaceResource = surfaceTest ? createStaticCollectionResource('probe:native-card-surface', surfaceTracks) : resource;
const surfaceCollection = { source: 'local' as const, id: 'probe:native-card-surface', name: '平面卡片编辑', type: 'playlist' as const, playlistId: 'probe-only', songIds: ['0', '1', '2'] };
const surfaceMutations = surfaceTest ? createCollectionMutationController({
    descriptor: surfaceCollection, resource: surfaceResource,
    port: { local: { removePlaylistSongs: async () => { window.__car15RemovalCalls = (window.__car15RemovalCalls ?? 0) + 1; } } },
    removeCacheEntry: async () => {},
    omni: {
        canEditCollectionTracks: () => false, canSubscribeCollection: () => false, canDislikeCollectionSongs: () => false,
        getSubscriptionStatus: async () => false, subscribe: async () => {}, likeSong: async () => {}, updateCollectionTracks: async () => {},
        dislikeSong: async () => ({}), getRecommendationHistoryDates: async () => [], getRecommendationHistorySongs: async () => [], getDailySongs: async () => [],
    },
}) : null;

type WallReactCommit = { id: string; phase: string; actualDuration: number; baseDuration: number; startTime: number; commitTime: number; };
declare global {
    interface Window {
        __car15ReactProfile?: { running: boolean; commits: WallReactCommit[]; };
        __car15RemovalCalls?: number;
        __car15SurfaceSelection?: string | number;
    }
}

// 仅显式诊断参数启用顶层 Profiler，常规性能样本不承担 React 提交观测成本。
const recordWallReactCommit: React.ProfilerOnRenderCallback = (id, phase, actualDuration, baseDuration, startTime, commitTime) => {
    const reading = window.__car15ReactProfile;
    if (reading?.running) reading.commits.push({ id, phase, actualDuration, baseDuration, startTime, commitTime });
};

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
    const wall = ready && (kind === 'directory'
        ? <GridMap embedded title="性能目录" items={items} onBack={noop} onSelectCollection={noop} theme={DEFAULT_THEME} isDaylight={false} isInteractive={active} />
        : <GridView title="性能歌曲" mode="tracks" resource={surfaceResource} collection={surfaceTest ? surfaceCollection : undefined} mutations={surfaceMutations} onSelectTrack={surfaceTest ? track => { window.__car15SurfaceSelection = track.id; } : undefined} morphPlan={cascadeTest ? { kind: 'cascade' } : undefined} onBack={noop} onDone={noop} theme={DEFAULT_THEME} isDaylight={false} isInteractive={active} />);
    return <div>
        <div style={{ position: 'fixed', top: 0, right: 0, zIndex: 999 }}>
            <button data-perf-directory onClick={() => setKind('directory')}>目录</button>
            <button data-perf-collection onClick={() => setKind('collection')}>歌曲</button>
            <button data-perf-pause onClick={() => setActive(value => !value)}>暂停</button>
        </div>
        {profileReact ? <React.Profiler id={kind} onRender={recordWallReactCommit}>{wall}</React.Profiler> : wall}
    </div>;
};

export default { id: 'androidWallPerf', title: 'Android 四向墙拖动性能', description: '3000 条固定数据、真实卡片、30fps 歌词设置，供相同条件前后对照。', Component: AndroidWallPerfProbe } satisfies ProbeDefinition;
