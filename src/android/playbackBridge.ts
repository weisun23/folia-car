import { FoliaCar, isAndroidCar } from './nativeBridge';
import { attachNativeAudio } from './nativeAudio';
import { nativeSongCacheKey, resolveNativeAudioSource, rememberNativePlayback, getAndroidCachedSongSource } from './cache';
import { usePlaybackStore } from '../stores/usePlaybackStore';
import { useAudioSettingsStore } from '../stores/useAudioSettingsStore';
import { omni } from '../services/onlineMusic/omni';
import { getPlaybackSongKey, getPlaybackSourceRef, isLocalPlaybackSong, isNavidromePlaybackSong, resolveNavidromePlaybackCarrier } from '../utils/appPlaybackGuards';
import { getSongAlbumLabel, getSongArtistLabel, getSongCoverUrl } from '../services/onlineMusic/songMetadata';
import { nextQueueIndex, queueIndexOf, shownLoopMode } from '../utils/playbackNeighbors';
import { getLocalSong } from '../services/db';
import { getNavidromeConfig, navidromeApi } from '../services/navidromeService';
import { toPlayableAudioUrl } from '../utils/appPlaybackHelpers';
import type { SongResult } from '../types';

// 在官方播放契约的集中接入点安装 Android 引擎，不复制队列和曲目切换业务。
const decks = new Map<string, { element: HTMLAudioElement; dispose: () => Promise<void> }>();
let refreshPreparedNext: () => void = () => undefined;
// 登录确认后复用现有预备槽位刷新：废弃在途地址并重新准备下一首，不触碰当前播放。
export { refreshPreparedNext as refreshAndroidPreparedNext };

export const androidPlaybackContext = (song: SongResult | null, source: string): Record<string, unknown> => {
    if (!song) return {};
    const audio = useAudioSettingsStore.getState();
    const ref = getPlaybackSourceRef(song);
    const level = omni.levelOfAudioSource(source) ?? (ref.kind === 'online' ? omni.resolveAudioQuality(ref.providerId, audio.audioQuality) : audio.audioQuality);
    return { song, cacheKey: nativeSongCacheKey(song, level), cacheEnabled: /^https?:/i.test(source) && audio.enableMediaCache && ref.kind === 'online' && !omni.isPreviewAudioSource(source) };
};

/** React ref 变更仅解除页面订阅，声音仍由原生服务持有。 */
export function bindAndroidAudioDeck(element: HTMLAudioElement | null, deckId: string): void {
    if (!isAndroidCar()) return;
    const previous = decks.get(deckId);
    if (previous?.element === element) return;
    if (previous) { void previous.dispose(); decks.delete(deckId); }
    if (!element) return;
    const dispose = attachNativeAudio(element, deckId, FoliaCar, {
        resolveSource: resolveNativeAudioSource,
        getContext: () => androidPlaybackContext(usePlaybackStore.getState().currentSong, element.getAttribute('src') ?? ''),
        onLoaded: () => refreshPreparedNext(),
    });
    decks.set(deckId, { element, dispose });
}

const nextSource = async (song: SongResult): Promise<string | null> => {
    if (isLocalPlaybackSong(song)) return (await getLocalSong(song.localRef.songId))?.filePath ?? null;
    if (isNavidromePlaybackSong(song)) {
        const carrier = resolveNavidromePlaybackCarrier(song);
        const config = getNavidromeConfig();
        return carrier && config ? navidromeApi.getStreamUrl(config, carrier.navidromeData.id, 'raw') : null;
    }
    const ref = getPlaybackSourceRef(song);
    const quality = useAudioSettingsStore.getState().audioQuality;
    const level = ref.kind === 'online' ? omni.resolveAudioQuality(ref.providerId, quality) : quality;
    // 与当前曲同样正规化在线来源，预备曲不能绕过已存在的公共 CDN HTTPS 规则。
    return await getAndroidCachedSongSource(song, level) ?? toPlayableAudioUrl((await omni.getAudioSource(song, quality))?.url);
};

/** 只准备下一首地址；媒体文件仍由原生播放器在播放时读取。 */
export function installAndroidNextTrack(): () => void {
    let generation = 0;
    let lastIdentity = '';
    const prepare = () => {
        const state = usePlaybackStore.getState();
        const audio = useAudioSettingsStore.getState();
        const song = state.currentSong;
        // 自动预备跟随当前生效的循环模式，单曲循环时手动切歌仍可用。
        const mode = shownLoopMode(audio.loopMode, state.isFmMode);
        const identity = `${song ? getPlaybackSongKey(song) : ''}:${state.audioSrc ?? ''}:${mode}`;
        if (identity === lastIdentity) return;
        lastIdentity = identity;
        const token = ++generation;
        // 队列或音质变化时先废弃旧预备项，解析失败／等待加载时由官方 ended 流程处理。
        void FoliaCar.setNext({ source: '', requestId: '' }).catch(error => console.warn('[AndroidPlayback] 清除下一首预备项失败', error));
        if (!song || !state.audioSrc || mode === 'one') return;
        if (![...decks.values()].some(deck => deck.element.currentSrc === state.audioSrc && deck.element.readyState >= 1)) return;
        const index = nextQueueIndex(state.playQueue.length, queueIndexOf(state.playQueue, song), mode);
        const next = index >= 0 ? state.playQueue[index] : null;
        if (!next || getPlaybackSongKey(next) === getPlaybackSongKey(song)) return;
        void nextSource(next).then(async source => {
            if (!source || token !== generation) return;
            const nativeSource = await resolveNativeAudioSource(source);
            if (token !== generation) return;
            await FoliaCar.setNext({ source: nativeSource, requestId: `next:${getPlaybackSongKey(next)}`, title: next.name, artist: getSongArtistLabel(next), album: getSongAlbumLabel(next), artwork: getSongCoverUrl(next), context: androidPlaybackContext(next, source) });
        }).catch(error => console.warn('[AndroidPlayback] 下一首地址暂不可用，将由原有切歌流程重试', error));
    };
    const offPlayback = usePlaybackStore.subscribe((state, previous) => {
        if (state.currentSong !== previous.currentSong || state.audioSrc !== previous.audioSrc || state.playQueue !== previous.playQueue) {
            lastIdentity = '';
            prepare();
        } else if (state.isFmMode !== previous.isFmMode) {
            prepare();
        }
    });
    const offAudio = useAudioSettingsStore.subscribe((state, previous) => { if (state.loopMode !== previous.loopMode || state.audioQuality !== previous.audioQuality) { lastIdentity = ''; prepare(); } });
    refreshPreparedNext = () => { lastIdentity = ''; prepare(); };
    return () => { generation++; refreshPreparedNext = () => undefined; offPlayback(); offAudio(); };
}

/** 复用官方媒体动作回调，把原生通知／方向盘的操作交回同一条业务路径。 */
export async function installAndroidMediaSession(): Promise<void> {
    // Android WebView 通常不暴露浏览器媒体 API；这里只补官方回调契约，系统会话仍由 Media3 提供。
    const session = navigator.mediaSession ?? ({} as MediaSession);
    if (!navigator.mediaSession) Object.defineProperty(navigator, 'mediaSession', { configurable: true, value: session });
    if (typeof globalThis.MediaMetadata !== 'function') {
        globalThis.MediaMetadata = class {
            title: string;
            artist: string;
            album: string;
            artwork: readonly MediaImage[];
            constructor(init: MediaMetadataInit = {}) {
                this.title = init.title ?? '';
                this.artist = init.artist ?? '';
                this.album = init.album ?? '';
                this.artwork = init.artwork ?? [];
            }
        };
    }
    console.info('[AndroidPlayback] 已接入原生媒体会话动作');
    const handlers = new Map<MediaSessionAction, MediaSessionActionHandler>();
    session.setActionHandler = (action, handler) => { if (handler) handlers.set(action, handler); else handlers.delete(action); };
    // Android 原生会话提供系统通知，浏览器会话仅作为官方动作契约，不再创建第二套通知。
    session.setPositionState = () => undefined;
    Object.defineProperty(session, 'playbackState', { configurable: true, writable: true, value: 'none' });
    let metadata: MediaMetadata | null = null;
    Object.defineProperty(session, 'metadata', {
        configurable: true,
        get: () => metadata,
        set: (value: MediaMetadata | null) => {
            metadata = value;
            if (!value) return;
            const currentSong = usePlaybackStore.getState().currentSong;
            const artwork = value.artwork.find(item => /^https?:/.test(item.src))?.src ?? (currentSong ? getSongCoverUrl(currentSong) : undefined);
            void FoliaCar.setMetadata({ title: value.title, artist: value.artist, album: value.album, artwork }).catch(error => console.warn('[AndroidPlayback] 更新媒体信息失败', error));
        },
    });
    await FoliaCar.addListener('mediaAction', ({ action }) => {
        const handler = handlers.get(action as MediaSessionAction);
        if (!handler) return;
        const run = () => {
            try { handler({ action } as MediaSessionActionDetails); }
            catch (error) { console.warn('[AndroidPlayback] 媒体动作执行失败', { action }, error); }
        };
        if (action === 'nexttrack') {
            // 原生已经开始预备曲时，把同一来源交给官方接管，断网时也不重复解析地址。
            void FoliaCar.getState().then(state => { rememberNativePlayback(state); run(); }).catch(error => { console.warn('[AndroidPlayback] 读取切歌快照失败', error); run(); });
        } else run();
    });
    document.addEventListener('visibilitychange', () => {
        document.documentElement.toggleAttribute('data-car-background', document.hidden);
        console.info('[AndroidPlayback] 界面可见状态变化', { visible: !document.hidden });
    });
}
