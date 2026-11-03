import React from 'react';
import { Capacitor } from '@capacitor/core';
import GridMap from '../../src/library/suites/grid/directory/GridMap';
import GridView from '../../src/library/suites/grid/collection/GridView';
import { DEFAULT_THEME } from '../../src/services/baseThemes';
import { createStaticCollectionResource } from '../../src/library/core/collection/resource/staticCollectionResource.service';
import { createCollectionMutationController } from '../../src/library/core/collection/mutations/collectionMutations.service';
import { createOnlineCollectionResource } from '../../src/library/core/collection/resource/onlineCollectionResource.service';
import { androidLibraryMoving } from '../../src/stores/motionSignals';
import { useHomeLayoutSettingsStore } from '../../src/stores/useHomeLayoutSettingsStore';
import { installGlobalVisualizerFrameRateLimiter, restoreGlobalVisualizerFrameRateLimiter } from '../../src/utils/frameRateLimiter';
import type { ProbeDefinition } from './definition';

// 真实 Android 墙的可重复拖动探针：固定数据与已解码图片，排除网络和播放器成本。
const cover = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#205070"/><circle cx="128" cy="128" r="80" fill="#f0ae68"/></svg>')}`;
const longNames = new URLSearchParams(window.location.search).has('long');
const profileReact = new URLSearchParams(window.location.search).has('react-profile');
const surfaceTest = new URLSearchParams(window.location.search).has('surface-test');
const cascadeTest = new URLSearchParams(window.location.search).has('cascade-test');
const coverBase = new URLSearchParams(window.location.search).get('cover-base');
const livePages = new URLSearchParams(window.location.search).has('live-pages');
const webTest = new URLSearchParams(window.location.search).has('web-test');
const libraryView = new URLSearchParams(window.location.search).get('library-view');
const initialSurface = new URLSearchParams(window.location.search).get('surface') === 'collection' ? 'collection' : 'directory';
const car16Test = Boolean(coverBase || livePages);
type Car16Event = { type: string; at: number; moving: boolean; [key: string]: unknown };
const recordCar16 = (type: string, details: Record<string, unknown> = {}) => {
    if (car16Test) (window.__car16Events ??= []).push({ type, at: performance.now(), moving: androidLibraryMoving.get(), ...details });
};
const itemCover = (index: number) => coverBase ? `${coverBase}/cover/${index}.png` : cover;
const longDetail = '很长的中文艺人专辑及说明用于核验截断与卡片边界 Long English artist album and description for card boundary verification '.repeat(6);
const items = Array.from({ length: 3000 }, (_, index) => ({ id: String(index), name: longNames ? `${index % 2 ? '很长的中文歌曲与歌单标题用于确认自适应卡片完整保留且不新增遮挡'.repeat(4) : 'A very long English playlist and song name for checking the dynamically enlarged polaroid card '.repeat(3)} ${index}` : `收藏 ${index}`, type: 'playlist' as const, coverUrl: itemCover(index), description: longNames ? longDetail : '固定性能测量数据' }));
// HTTP 封面使用本地曲目身份，避免网易云规范化器将测试端口强制改为 HTTPS；仍走完整缓存与队列。
const tracks = items.map((item, index) => ({ id: index, name: item.name, duration: 180000, artists: [{ id: 1, name: longNames ? `艺人 ${longDetail}` : '歌手' }], album: { id: 1, name: longNames ? `专辑 ${longDetail}` : '专辑', coverUrl: item.coverUrl }, coverUrl: item.coverUrl, ...(coverBase ? { isLocal: true, localRef: { songId: String(index) }, sourceRef: { kind: 'local', mediaId: String(index) } } : {}), ...(longNames ? { description: longDetail } : {}) })) as never;
const resource = createStaticCollectionResource('probe:android-wall', tracks);
// car16 只替换上游及磁盘边界，分页、停稳等待、合并与队列均使用生产实现。
const liveCollection = { source: 'online' as const, providerId: 'netease' as const, id: 'car16-pages', name: '分页门控', type: 'playlist', trackCount: 700 };
const liveResource = livePages ? createOnlineCollectionResource('probe:car16-pages', {
    getCollectionTracks: async (_collection, page) => {
        recordCar16('page-request', page);
        const response = await fetch(`${coverBase}/pages?${new URLSearchParams({ limit: String(page.limit), offset: String(page.offset) })}`);
        const result = await response.json();
        recordCar16('page-response', { ...page, count: result.items.length });
        return result;
    },
    getCollectionDetail: async () => null, getPersonalFm: async () => [], getDailySongs: async () => [],
    readCache: async () => ({ tracks: [], snapshotTime: 0, schemaVersion: 0 }),
    writeCache: async (_key, nextTracks, _time, progress) => { recordCar16('page-cache', { count: nextTracks.length, ...progress }); },
}) : null;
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
        __car16Events?: Car16Event[];
    }
}

// 仅显式诊断参数启用顶层 Profiler，常规性能样本不承担 React 提交观测成本。
const recordWallReactCommit: React.ProfilerOnRenderCallback = (id, phase, actualDuration, baseDuration, startTime, commitTime) => {
    const reading = window.__car15ReactProfile;
    if (reading?.running) reading.commits.push({ id, phase, actualDuration, baseDuration, startTime, commitTime });
};

const AndroidWallPerfProbe = () => {
    const [kind, setKind] = React.useState<string>(initialSurface);
    const [active, setActive] = React.useState(true);
    const [ready, setReady] = React.useState(false);
    React.useEffect(() => {
        const previousView = useHomeLayoutSettingsStore.getState().androidLibraryView;
        // 合成墙诊断仅覆盖当前内存选择，不污染真实用户保存的本机默认方式。
        if (libraryView === 'wall' || libraryView === 'grid' || libraryView === 'mosaic') useHomeLayoutSettingsStore.setState({ androidLibraryView: libraryView });
        const originalNative = Capacitor.isNativePlatform;
        const originalPlatform = Capacitor.getPlatform;
        Capacitor.isNativePlatform = () => !webTest;
        Capacitor.getPlatform = () => webTest ? 'web' : 'android';
        if (!webTest) document.documentElement.dataset.foliaCar = 'true';
        document.documentElement.style.setProperty('--car-player-room', '0px', 'important');
        document.documentElement.style.setProperty('--car-nav-width', '0px', 'important');
        document.documentElement.style.setProperty('--car-nav-height', '0px', 'important');
        installGlobalVisualizerFrameRateLimiter(30);
        const stopMotion = car16Test ? androidLibraryMoving.on('change', moving => recordCar16('moving', { moving })) : noop;
        const stopResource = liveResource?.subscribe(() => recordCar16('page-snapshot', { count: liveResource.getSnapshot().tracks.length, status: liveResource.getSnapshot().status }));
        setReady(true);
        return () => {
            useHomeLayoutSettingsStore.setState({ androidLibraryView: previousView });
            stopMotion();
            stopResource?.();
            Capacitor.isNativePlatform = originalNative;
            Capacitor.getPlatform = originalPlatform;
            delete document.documentElement.dataset.foliaCar;
            restoreGlobalVisualizerFrameRateLimiter();
        };
    }, []);
    // 生产宿主在可见时ensure、隐藏/离页时pause；探针同样承担这个宿主边界。
    React.useEffect(() => {
        if (!ready || !liveResource || kind !== 'collection' || !active) return;
        liveResource.ensure(liveCollection, {});
        return () => liveResource.pause();
    }, [ready, kind, active]);
    const wall = ready && kind !== 'none' && (kind === 'directory'
        ? <GridMap embedded title="性能目录" items={items} onBack={noop} onSelectCollection={collection => { window.__car15SurfaceSelection = collection.id; }} theme={DEFAULT_THEME} isDaylight={false} isInteractive={active} />
        : <GridView title="性能歌曲" mode="tracks" resource={liveResource ?? surfaceResource} collection={livePages ? liveCollection : surfaceTest ? surfaceCollection : undefined} mutations={surfaceMutations} onSelectTrack={surfaceTest ? track => { window.__car15SurfaceSelection = track.id; } : undefined} morphPlan={cascadeTest ? { kind: 'cascade' } : undefined} onBack={noop} onDone={noop} theme={DEFAULT_THEME} isDaylight={false} isInteractive={active} />);
    return <div>
        <div style={{ position: 'fixed', top: 0, right: 0, zIndex: 999 }}>
            <button data-perf-directory onClick={() => setKind('directory')}>目录</button>
            <button data-perf-collection onClick={() => setKind('collection')}>歌曲</button>
            <button data-perf-pause onClick={() => setActive(value => !value)}>暂停</button>
            {car16Test && <button data-perf-unmount onClick={() => setKind('none')}>离页</button>}
        </div>
        {profileReact ? <React.Profiler id={kind} onRender={recordWallReactCommit}>{wall}</React.Profiler> : wall}
    </div>;
};

export default { id: 'androidWallPerf', title: 'Android 四向墙拖动性能', description: '3000 条固定数据、真实卡片、30fps 歌词设置，供相同条件前后对照。', Component: AndroidWallPerfProbe } satisfies ProbeDefinition;
