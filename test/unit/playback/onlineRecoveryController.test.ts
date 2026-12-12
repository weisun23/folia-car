import { beforeEach, describe, expect, it, vi } from 'vitest';

const loadAudioSourceMock = vi.hoisted(() => vi.fn());
const setAudioSrcMock = vi.hoisted(() => vi.fn());
const setPlayQueueMock = vi.hoisted(() => vi.fn());
const playbackState = vi.hoisted(() => ({ playQueue: [] as unknown[], playerState: '', setPlayerState: vi.fn() }));

vi.mock('@/services/onlinePlayback', () => ({
    loadOnlineSongAudioSource: loadAudioSourceMock,
    applyOnlineAudioSourceMetadata: (song: unknown, replayGain?: unknown) => (replayGain ? { ...(song as object), replayGain } : song),
}));
vi.mock('@/stores/usePlaybackStore', () => ({
    usePlaybackStore: { getState: () => playbackState },
    setAudioSrc: setAudioSrcMock,
    setCurrentSong: vi.fn(),
    setPlayQueue: setPlayQueueMock,
}));

import {
    createOnlineRecoveryController,
    getOnlineRecoveryKey,
    type OnlineRecovery,
} from '@/components/app/playback/restore/createOnlineRecoveryController';
import { onlineFailureOf } from '@/services/onlineMusic/failure/onlineFailureCase';
import { askForSong, dropPlaysInFlight, startPlay } from '@/components/app/playback/currentSong';
import { handleOnlineMediaFailure } from '@/components/app/playback/handleOnlineMediaFailure';
import { attachNativeAudio } from '@/android/nativeAudio';
import type { FoliaCarPlugin, NativeLoadRequest, NativePlaybackState } from '@/android/nativeBridge';
import { PlayerState, type SongResult } from '@/types';

// test/unit/playback/onlineRecoveryController.test.ts

const song: SongResult = {
    id: 'qq-song',
    name: 'Song',
    artists: [],
    album: { id: 'album', name: 'Album' },
    durationMs: 1000,
    qqMid: '004Th6td4LaoZs',
    sourceRef: { kind: 'online', providerId: 'qq', mediaId: '004Th6td4LaoZs' },
};

const otherSong: SongResult = {
    id: 'qq-other',
    name: 'Other',
    artists: [],
    album: { id: 'album', name: 'Album' },
    durationMs: 1000,
    qqMid: '000OtherSongMid',
    sourceRef: { kind: 'online', providerId: 'qq', mediaId: '000OtherSongMid' },
};

const ref = <T,>(value: T) => ({ current: value });

// QQ mints a fresh vkey/guid per request, so consecutive refreshes of one file differ only in query.
const streamUrl = (vkey: string) =>
    `http://isure.stream.qqmusic.qq.com/M800004Th6td4LaoZs004Th6td4LaoZs.mp3?guid=${vkey}&vkey=${vkey}&uin=1&fromtag=8`;

const createController = (audioSrc: string, {
    currentSong = song,
    recoveryRef = ref(new Map<string, Promise<OnlineRecovery>>()),
    blobUrlRef = ref<string | null>(null),
}: {
    currentSong?: SongResult;
    recoveryRef?: { current: Map<string, Promise<OnlineRecovery>> };
    blobUrlRef?: { current: string | null };
} = {}) => {
    const lastAudioRecoverySourceRef = ref<string | null>(null);
    const audioRef = ref<HTMLAudioElement | null>({ currentTime: 0, currentSrc: audioSrc } as HTMLAudioElement);
    const shouldAutoPlayRef = ref(false);
    const pendingResumeTimeRef = ref<number | null>(null);
    const persistLastPlaybackCache = vi.fn(async () => undefined);

    // The recovery works for the song the player was last asked for.
    askForSong(currentSong);
    const controller = createOnlineRecoveryController({
        audioQuality: 'high',
        currentSong,
        audioSrc,
        audioRef,
        blobUrlRef,
        shouldAutoPlayRef,
        pendingResumeTimeRef,
        onlinePlaybackRecoveryRef: recoveryRef,
        lastAudioRecoverySourceRef,
        currentOnlineAudioUrlFetchedAtRef: ref<number | null>(null),
        persistLastPlaybackCache,
        onlineAudioUrlTtlMs: 60_000,
        onlineAudioUrlRefreshBufferMs: 5_000,
    });

    return {
        controller, lastAudioRecoverySourceRef, shouldAutoPlayRef, recoveryRef,
        blobUrlRef, pendingResumeTimeRef, persistLastPlaybackCache, audioRef,
    };
};

type LoaderResult = { kind: 'ok'; audioSrc: string; blobUrl?: string; replayGain?: unknown } | { kind: 'unavailable'; failure: unknown };
// What the loader answers where the platform could not be reached.
const unreachable = () => onlineFailureOf({ operation: 'audio', providerId: 'qq' }, { detail: { case: 'unreachable' } });
const pendingLoad = () => {
    let finish!: (result: LoaderResult) => void;
    const promise = new Promise<LoaderResult>(resolve => { finish = resolve; });
    return { promise, finish };
};

// 用真实NativeAudio事件连接恢复控制器；只替换原生设备与平台取地址这两个外部边界。
class RecoveryAudioHost extends EventTarget {
    attributes = new Map<string, string>();
    getAttribute(name: string) { return this.attributes.get(name) ?? null; }
    setAttribute(name: string, value: string) { this.attributes.set(name, value); }
    removeAttribute(name: string) { this.attributes.delete(name); }
}

describe('online playback recovery bounds', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        loadAudioSourceMock.mockReset();
    });

    it.each(['ERROR_CODE_DECODING_FAILED', 'ERROR_CODE_PARSING_CONTAINER_MALFORMED', 'ERROR_CODE_DECODING_FORMAT_UNSUPPORTED'])(
        '原生HTTP坏缓存恢复真实绕过相同音质cacheKey且只消费一次：%s', async nativeCode => {
        const source = streamUrl('one');
        const { controller, audioRef } = createController(source);
        const audio = new RecoveryAudioHost() as unknown as HTMLAudioElement;
        audioRef.current = audio;
        const loads: NativeLoadRequest[] = [];
        let state = {} as NativePlaybackState;
        let listener!: (state: NativePlaybackState) => void;
        const bridge = {
            getState: async () => state,
            load: async (request: NativeLoadRequest) => {
                loads.push(request);
                // 坏字节在磁盘边界；重新取相同URL或禁写都仍会读坏缓存，只有禁读能成功。
                const badCopy = loads.length === 2 && request.context?.cacheReadEnabled !== false;
                state = { ...request, duration: 240, buffered: 120, playing: false, ended: false,
                    error: badCopy ? `${nativeCode}: 音频读取失败` : null };
                return state;
            },
            play: async () => { state = { ...state, playing: !state.error, playWhenReady: true }; return state; },
            pause: async () => { state = { ...state, playing: false, playWhenReady: false }; return state; },
            seek: async () => undefined,
            setVolume: async () => undefined,
            addListener: async (_event: string, callback: typeof listener) => { listener = callback; return { remove: async () => undefined }; },
        } as unknown as FoliaCarPlugin;
        const dispose = attachNativeAudio(audio, 'A', bridge, {
            clock: () => 0, getContext: () => ({ cacheKey: 'audio:qq:fixture:high', cacheEnabled: false }),
        });
        try {
            audio.src = source;
            await audio.play();
            state = { ...state, position: 95, playing: false, playWhenReady: true, error: `${nativeCode}: 音频读取失败` };
            listener(state);
            loadAudioSourceMock.mockResolvedValue({ kind: 'ok', audioSrc: source });
            const skip = vi.fn();
            await handleOnlineMediaFailure({ audioElement: audio, failedSrc: source, song, autoplay: true,
                recoverOnlinePlaybackSource: controller.recoverOnlinePlaybackSource, skipAfterPlaybackFailure: skip });
            expect(audio.error).toBeNull();
            expect(audio.paused).toBe(false);
            expect(loads[1]).toMatchObject({ position: 95, context: { cacheKey: 'audio:qq:fixture:high', cacheEnabled: false, cacheReadEnabled: false } });
            expect(loadAudioSourceMock).toHaveBeenCalledWith(song, 'high', null, expect.objectContaining({ bypassMediaCache: true }));
            expect(skip).not.toHaveBeenCalled();
            // 下一次显式重载不继承已消费的禁读标记；有界恢复控制器也不再次自动取源。
            state = { ...state, error: `${nativeCode}: 音频读取失败` };
            listener(state);
            await expect(controller.recoverOnlinePlaybackSource({ failedSrc: source, autoplay: true })).resolves.toEqual({ recovered: false });
            expect(loadAudioSourceMock).toHaveBeenCalledTimes(1);
            audio.load();
            await new Promise(resolve => setTimeout(resolve, 0));
            expect(loads[2].context?.cacheReadEnabled).toBeUndefined();
        } finally { await dispose(); }
    });

    it('keys retries on the media path so a re-minted stream token cannot restart the loop', () => {
        expect(getOnlineRecoveryKey(streamUrl('one'))).toBe(getOnlineRecoveryKey(streamUrl('two')));
        expect(getOnlineRecoveryKey(streamUrl('one')))
            .toBe('http://isure.stream.qqmusic.qq.com/M800004Th6td4LaoZs004Th6td4LaoZs.mp3');
        // YouTube Music 的地址每次请求都换一把 key：同一首歌必须落在同一个重试 key 上。
        expect(getOnlineRecoveryKey('folia-ytm://audio/m9SMT5ipbxk?k=one'))
            .toBe(getOnlineRecoveryKey('folia-ytm://audio/m9SMT5ipbxk?k=two'));
        expect(getOnlineRecoveryKey('folia-ytm://audio/m9SMT5ipbxk?k=one'))
            .not.toBe(getOnlineRecoveryKey('folia-ytm://audio/ZRtdQ81jPUQ?k=one'));
        expect(getOnlineRecoveryKey('blob:folia/abc')).toBe('blob:folia/abc');
        expect(getOnlineRecoveryKey(null)).toBeNull();
    });

    it('refuses a second recovery for the same media file after the refreshed URL also fails', async () => {
        const firstUrl = streamUrl('one');
        const { controller } = createController(firstUrl);
        loadAudioSourceMock.mockResolvedValue({ kind: 'ok', audioSrc: streamUrl('two') });

        await expect(controller.recoverOnlinePlaybackSource({ failedSrc: firstUrl, autoplay: true }))
            .resolves.toEqual({ recovered: true });
        // The refreshed URL fails too. Before this guard the differing vkey made it look brand new,
        // so the error -> refresh -> error cycle never reached skipAfterPlaybackFailure().
        await expect(controller.recoverOnlinePlaybackSource({ failedSrc: streamUrl('two'), autoplay: true }))
            .resolves.toEqual({ recovered: false });
        expect(loadAudioSourceMock).toHaveBeenCalledTimes(1);
    });

    it('换到另一 CDN 仍只自动恢复一次，允许手动重试，真正播放后重新允许自动恢复', async () => {
        const { controller, lastAudioRecoverySourceRef } = createController(streamUrl('expired'));
        const renewed = 'https://backup.example/track.mp3?signature=fresh';
        loadAudioSourceMock.mockResolvedValue({ kind: 'ok', audioSrc: renewed });
        await expect(controller.recoverOnlinePlaybackSource({ autoplay: true })).resolves.toEqual({ recovered: true });
        const retry = () => controller.recoverOnlinePlaybackSource({ failedSrc: renewed, autoplay: true });
        await expect(retry()).resolves.toEqual({ recovered: false });
        expect(loadAudioSourceMock).toHaveBeenCalledTimes(1);
        const manual = controller.recoverOnlinePlaybackSource({ failedSrc: renewed, autoplay: true, force: true });
        await expect(manual).resolves.toEqual({ recovered: true });
        await expect(retry()).resolves.toEqual({ recovered: false });
        expect(loadAudioSourceMock).toHaveBeenCalledTimes(2);
        lastAudioRecoverySourceRef.current = null;
        await expect(retry()).resolves.toEqual({ recovered: true });
    });

    it('网络恢复拿到的缓存副本解码失败，仍能绕开坏缓存取一次真实地址', async () => {
        const { controller } = createController(streamUrl('expired'));
        const blob = 'blob:folia/cached';
        loadAudioSourceMock.mockResolvedValueOnce({ kind: 'ok', audioSrc: blob, blobUrl: blob })
            .mockResolvedValueOnce({ kind: 'ok', audioSrc: streamUrl('renewed') });
        await controller.recoverOnlinePlaybackSource({ autoplay: true });
        const recovery = controller.recoverOnlinePlaybackSource({ failedSrc: blob, autoplay: true, bypassMediaCache: true });
        await expect(recovery).resolves.toEqual({ recovered: true });
        expect(loadAudioSourceMock.mock.calls[1][3].bypassMediaCache).toBe(true);
        await expect(controller.recoverOnlinePlaybackSource({ failedSrc: streamUrl('renewed'), autoplay: true }))
            .resolves.toEqual({ recovered: false });
    });

    it('lets a forced (manual) retry bypass the per-file guard', async () => {
        const firstUrl = streamUrl('one');
        const { controller } = createController(firstUrl);
        loadAudioSourceMock.mockResolvedValue({ kind: 'ok', audioSrc: streamUrl('two') });

        await controller.recoverOnlinePlaybackSource({ failedSrc: firstUrl, autoplay: true });
        await expect(controller.recoverOnlinePlaybackSource({ failedSrc: streamUrl('two'), autoplay: true, force: true }))
            .resolves.toEqual({ recovered: true });
        expect(loadAudioSourceMock).toHaveBeenCalledTimes(2);
    });

    it('allows a refresh again once the source actually played', async () => {
        const firstUrl = streamUrl('one');
        const { controller, lastAudioRecoverySourceRef } = createController(firstUrl);
        loadAudioSourceMock.mockResolvedValue({ kind: 'ok', audioSrc: streamUrl('two') });

        await controller.recoverOnlinePlaybackSource({ failedSrc: firstUrl, autoplay: true });
        // Stands in for the audio element's `playing` event clearing the guard.
        lastAudioRecoverySourceRef.current = null;

        await expect(controller.recoverOnlinePlaybackSource({ failedSrc: streamUrl('two'), autoplay: true }))
            .resolves.toEqual({ recovered: true });
        expect(loadAudioSourceMock).toHaveBeenCalledTimes(2);
    });

    it('commits a refreshed source without autoplay after pause during its fetch', async () => {
        const { controller, shouldAutoPlayRef } = createController(streamUrl('one'));
        const load = pendingLoad();
        loadAudioSourceMock.mockImplementation(() => load.promise);
        let wantsPlayback = true;
        const recovery = controller.recoverOnlinePlaybackSource({
            autoplay: true, shouldAutoplay: () => wantsPlayback,
        });
        wantsPlayback = false;
        load.finish({ kind: 'ok', audioSrc: streamUrl('two') });
        await expect(recovery).resolves.toEqual({ recovered: true });
        expect(setAudioSrcMock).toHaveBeenCalledWith(streamUrl('two'));
        expect(shouldAutoPlayRef.current).toBe(false);
    });

    it('honors a later resume before the pending refresh commits', async () => {
        const { controller, shouldAutoPlayRef } = createController(streamUrl('one'));
        const load = pendingLoad();
        loadAudioSourceMock.mockImplementation(() => load.promise);
        let wantsPlayback = true;
        const recovery = controller.recoverOnlinePlaybackSource({
            autoplay: true, shouldAutoplay: () => wantsPlayback,
        });
        wantsPlayback = false;
        wantsPlayback = true;
        load.finish({ kind: 'ok', audioSrc: streamUrl('two') });
        await expect(recovery).resolves.toEqual({ recovered: true });
        expect(setAudioSrcMock).toHaveBeenCalledWith(streamUrl('two'));
        expect(shouldAutoPlayRef.current).toBe(true);
    });
});

describe('online playback recovery results', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        loadAudioSourceMock.mockReset();
    });

    it('asks the loader for a refresh and passes bypassMediaCache through', async () => {
        const { controller } = createController('blob:folia/cached');
        loadAudioSourceMock.mockResolvedValue({ kind: 'ok', audioSrc: streamUrl('two') });

        await controller.recoverOnlinePlaybackSource({ failedSrc: 'blob:folia/cached', autoplay: true, bypassMediaCache: true });
        expect(loadAudioSourceMock).toHaveBeenCalledWith(song, 'high', null, {
            bypassMediaCache: true, retry: { isCurrent: expect.any(Function) },
        });
    });

    it('hands on a loader failure as it was, touching neither queue nor cache', async () => {
        const { controller, persistLastPlaybackCache } = createController(streamUrl('one'));
        const failure = onlineFailureOf({ operation: 'audio', providerId: 'qq' }, { detail: { case: 'sign-in-needed' } });
        loadAudioSourceMock.mockResolvedValue({ kind: 'unavailable', failure });

        const result = await controller.recoverOnlinePlaybackSource({ failedSrc: streamUrl('one'), autoplay: true });
        expect(result).toEqual({ recovered: false, failure });
        expect(setAudioSrcMock).not.toHaveBeenCalled();
        expect(setPlayQueueMock).not.toHaveBeenCalled();
        expect(persistLastPlaybackCache).not.toHaveBeenCalled();
    });

    it.each(([
        'playing', 'new-url', 'lost-focus', 'suppressed', 'focus-returned',
        'paused-before-source', 'paused-during-native-load', 'reload-fails',
    ] as const)
        .flatMap(intent => [{ intent, cacheFailure: false }, { intent, cacheFailure: true }]))(
        '原生音频出错后从95秒恢复：$intent cacheFailure=$cacheFailure', async ({ intent, cacheFailure }) => {
        const failedSrc = streamUrl('one');
        const { controller, audioRef, pendingResumeTimeRef, shouldAutoPlayRef } = createController(failedSrc);
        const audio = new RecoveryAudioHost() as unknown as HTMLAudioElement;
        audioRef.current = audio;
        const loads: NativeLoadRequest[] = [];
        const seekPositions: number[] = [];
        playbackState.playerState = PlayerState.PLAYING;
        let plays = 0;
        let wantsPlayback = true;
        let finishReload!: () => void;
        const reloadGate = new Promise<void>(resolve => { finishReload = resolve; });
        let listener!: (state: NativePlaybackState) => void;
        let state = {} as NativePlaybackState;
        const bridge = {
            getState: async () => state,
            load: async (request: NativeLoadRequest) => {
                loads.push(request);
                if (loads.length === 2 && intent === 'paused-during-native-load') await reloadGate;
                state = { ...request, duration: 240, buffered: 120, playing: false, ended: false,
                    error: loads.length === 2 && intent === 'reload-fails' ? 'ERROR_CODE_IO_NETWORK_CONNECTION_FAILED: 音频读取失败' : null };
                listener(state); // 原生service.load同时publish；暂停不能阻止新请求的metadata到达。
                return state;
            },
            play: async () => { plays++; state = { ...state, playing: true, playWhenReady: true }; return state; },
            pause: async () => { state = { ...state, playing: false, playWhenReady: false }; return state; },
            seek: async ({ position }: { position: number }) => { seekPositions.push(position); },
            setVolume: async () => undefined,
            addListener: async (_event: string, callback: typeof listener) => {
                listener = callback;
                return { remove: async () => undefined };
            },
        } as unknown as FoliaCarPlugin;
        const dispose = attachNativeAudio(audio, 'A', bridge, {
            clock: () => 0, getContext: () => ({ cacheKey: 'fixture:high', cacheEnabled: false }),
        });
        audio.addEventListener('loadedmetadata', () => {
            if (pendingResumeTimeRef.current === null) return;
            audio.currentTime = pendingResumeTimeRef.current;
            pendingResumeTimeRef.current = null;
        });
        audio.src = failedSrc;
        await audio.play();
        const load = pendingLoad();
        loadAudioSourceMock.mockImplementation(() => load.promise);
        const skip = vi.fn();
        let handling!: Promise<void>;
        audio.addEventListener('error', () => {
            handling = handleOnlineMediaFailure({
                audioElement: audio, failedSrc, song, autoplay: true, shouldAutoplay: () => wantsPlayback,
                recoverOnlinePlaybackSource: controller.recoverOnlinePlaybackSource, skipAfterPlaybackFailure: skip,
            });
        });
        state = { ...state, position: 95, playing: false, playWhenReady: true,
            error: `${cacheFailure ? 'ERROR_CODE_DECODING_FAILED' : 'ERROR_CODE_IO_NETWORK_CONNECTION_FAILED'}: 音频读取失败` };
        listener(state);
        if (intent === 'paused-before-source') { wantsPlayback = false; audio.pause(); }
        if (intent === 'lost-focus') {
            // 错误会持久发布；原生失焦时只有播放意图改变，页面不会收到另一次 error。
            state = { ...state, playWhenReady: false, playWhenReadyChangeReason: 2 };
            listener(state);
        }
        if (intent === 'suppressed' || intent === 'focus-returned') {
            state = { ...state, suppressionReason: 1 };
            listener(state);
            if (intent === 'focus-returned') {
                state = { ...state, suppressionReason: 0 };
                listener(state);
            }
        }
        const renewed = intent === 'new-url' ? streamUrl('renewed') : failedSrc;
        if (intent === 'new-url') {
            // 模拟 React 提交新签名和切源 effect；要求元数据返回之前就从断点加载。
            setAudioSrcMock.mockImplementationOnce((src: string) => {
                audio.src = src;
                audio.pause();
                audio.load();
                if (shouldAutoPlayRef.current) { shouldAutoPlayRef.current = false; void audio.play(); }
            });
        }
        load.finish({ kind: 'ok', audioSrc: renewed });
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(loads).toHaveLength(2);
        if (intent === 'paused-during-native-load') { wantsPlayback = false; audio.pause(); finishReload(); }
        await handling;
        expect(loads[1].position).toBe(95);
        expect(loads[1].context?.cacheReadEnabled).toBe(cacheFailure ? false : undefined);
        expect(loads[1].requestId).not.toBe(loads[0].requestId);
        if (intent === 'reload-fails') {
            expect(loadAudioSourceMock).toHaveBeenCalledTimes(1);
            expect(skip).toHaveBeenCalledTimes(1);
            expect(audio.error?.code).toBe(2);
            await dispose();
            return;
        }
        expect(seekPositions).toContain(95);
        expect(audio.currentTime).toBe(95);
        const resumed = intent === 'playing' || intent === 'new-url' || intent === 'focus-returned';
        expect(audio.paused).toBe(!resumed);
        expect(plays).toBe(resumed ? 2 : 1);
        if (intent === 'lost-focus' || intent === 'suppressed') {
            expect(loads[1].playWhenReady).toBe(false);
            expect(playbackState.setPlayerState).toHaveBeenCalledWith(PlayerState.PAUSED);
        }
        expect(skip).not.toHaveBeenCalled();
        expect(pendingResumeTimeRef.current).toBeNull();
        expect(shouldAutoPlayRef.current).toBe(false);
        await dispose();
    });

    // The loader answers a failure instead of throwing (onlinePlayback.ts): a throw is not a platform's, so nothing says more.
    it('sorts a thrown loader error instead of reporting a bare failure', async () => {
        const { controller } = createController(streamUrl('one'));
        loadAudioSourceMock.mockRejectedValue(new TypeError('Failed to fetch'));
        vi.spyOn(console, 'error').mockImplementation(() => undefined);

        const result = await controller.recoverOnlinePlaybackSource({ failedSrc: streamUrl('one'), autoplay: true });
        expect(result).toMatchObject({ recovered: false, failure: { case: 'unknown', operation: 'audio', providerId: 'qq' } });
        expect(setPlayQueueMock).not.toHaveBeenCalled();
    });

    it.each(['pending-play', 'drop', 'new-element'] as const)('旧曲恢复过程中 %s 使重试与迟到结果一起失效', async action => {
        const { controller, audioRef, pendingResumeTimeRef } = createController(streamUrl('one'));
        const load = pendingLoad();
        loadAudioSourceMock.mockImplementation(() => load.promise);
        const recovery = controller.recoverOnlinePlaybackSource({ resumeAt: 95, autoplay: true });
        if (action === 'pending-play') startPlay();
        if (action === 'drop') dropPlaysInFlight();
        if (action === 'new-element') audioRef.current = { currentSrc: streamUrl('other') } as HTMLAudioElement;
        load.finish({ kind: 'ok', audioSrc: streamUrl('renewed') });
        await expect(recovery).resolves.toEqual({ recovered: false, stale: true });
        expect(loadAudioSourceMock.mock.calls[0][3].retry.isCurrent()).toBe(false);
        expect(setAudioSrcMock).not.toHaveBeenCalled();
        expect(pendingResumeTimeRef.current).toBeNull();
    });

    it('reports stale when the song changes while the refresh is in flight', async () => {
        const { controller } = createController(streamUrl('one'));
        const load = pendingLoad();
        loadAudioSourceMock.mockImplementation(() => load.promise);

        const recovery = controller.recoverOnlinePlaybackSource({ failedSrc: streamUrl('one'), autoplay: true });
        askForSong(otherSong);
        load.finish({ kind: 'ok', audioSrc: streamUrl('two') });

        await expect(recovery).resolves.toEqual({ recovered: false, stale: true });
        expect(setAudioSrcMock).not.toHaveBeenCalled();
    });

    // 同一首歌重新点播落地：key 不变、代次变了。旧刷新的结果不能暂停新播放，也不能把它的音源和进度换回出错时的样子。
    it.each([
        ['fails', { kind: 'unavailable', failure: unreachable() }],
        ['succeeds', { kind: 'ok', audioSrc: 'blob:folia/old-refresh', blobUrl: 'blob:folia/old-refresh' }],
    ] as const)('reports stale when the same song is played again while its refresh %s', async (_outcome, loaded) => {
        const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
        const { controller, blobUrlRef, pendingResumeTimeRef } = createController(streamUrl('one'), {
            blobUrlRef: ref<string | null>('blob:folia/replay'),
        });
        const load = pendingLoad();
        loadAudioSourceMock.mockImplementation(() => load.promise);

        const recovery = controller.recoverOnlinePlaybackSource({ failedSrc: streamUrl('one'), resumeAt: 95, autoplay: true });
        askForSong(song); // playSong asked for the same song again
        load.finish(loaded);

        await expect(recovery).resolves.toEqual({ recovered: false, stale: true });
        expect(setAudioSrcMock).not.toHaveBeenCalled();
        expect(pendingResumeTimeRef.current).toBeNull();
        expect(blobUrlRef.current).toBe('blob:folia/replay');
        expect(revoke).not.toHaveBeenCalledWith('blob:folia/replay');
        if (loaded.kind === 'ok') expect(revoke).toHaveBeenCalledWith('blob:folia/old-refresh');
        revoke.mockRestore();
    });

    it('starts a replay its own refresh instead of joining the one left from the earlier playback', async () => {
        const { controller, recoveryRef } = createController(streamUrl('one'));
        const oldLoad = pendingLoad();
        const newLoad = pendingLoad();
        loadAudioSourceMock.mockImplementationOnce(() => oldLoad.promise).mockImplementationOnce(() => newLoad.promise);

        const oldRecovery = controller.recoverOnlinePlaybackSource({ autoplay: true, force: true });
        askForSong(song);
        const newRecovery = controller.recoverOnlinePlaybackSource({ autoplay: true, force: true });
        expect(loadAudioSourceMock).toHaveBeenCalledTimes(2);

        // The old task settles first; its cleanup must leave the replay's in-flight entry alone.
        oldLoad.finish({ kind: 'unavailable', failure: unreachable() });
        await expect(oldRecovery).resolves.toEqual({ recovered: false, stale: true });
        expect(recoveryRef.current.size).toBe(1);
        const joined = controller.recoverOnlinePlaybackSource({ autoplay: true, force: true });
        expect(loadAudioSourceMock).toHaveBeenCalledTimes(2);

        newLoad.finish({ kind: 'ok', audioSrc: streamUrl('two') });
        await expect(newRecovery).resolves.toEqual({ recovered: true });
        await expect(joined).resolves.toEqual({ recovered: true });
        expect(setAudioSrcMock).toHaveBeenCalledWith(streamUrl('two'));
        expect(recoveryRef.current.size).toBe(0);
    });

    it('gives a second song its own recovery while the first one is still in flight', async () => {
        const recoveryRef = ref(new Map<string, Promise<OnlineRecovery>>());
        const first = createController(streamUrl('one'), { recoveryRef });
        const firstLoad = pendingLoad();
        loadAudioSourceMock.mockImplementationOnce(() => firstLoad.promise);
        const firstRecovery = first.controller.recoverOnlinePlaybackSource({ failedSrc: streamUrl('one'), autoplay: true });

        // The listener moves on (the helper asks for the new song); App rebuilds the controller for it over the same refs.
        const second = createController('https://cdn.example/other.mp3', { currentSong: otherSong, recoveryRef });
        loadAudioSourceMock.mockResolvedValueOnce({ kind: 'ok', audioSrc: 'https://cdn.example/other-fresh.mp3' });
        const secondRecovery = second.controller.recoverOnlinePlaybackSource({ failedSrc: 'https://cdn.example/other.mp3', autoplay: true });

        await expect(secondRecovery).resolves.toEqual({ recovered: true });
        firstLoad.finish({ kind: 'ok', audioSrc: streamUrl('two') });
        await expect(firstRecovery).resolves.toEqual({ recovered: false, stale: true });

        expect(loadAudioSourceMock).toHaveBeenCalledTimes(2);
        expect(setAudioSrcMock).toHaveBeenCalledTimes(1);
        expect(setAudioSrcMock).toHaveBeenCalledWith('https://cdn.example/other-fresh.mp3');
        expect(recoveryRef.current.size).toBe(0);
    });

    it('shares one in-flight recovery between callers for the same song', async () => {
        const { controller } = createController(streamUrl('one'));
        const load = pendingLoad();
        loadAudioSourceMock.mockImplementation(() => load.promise);

        const first = controller.recoverOnlinePlaybackSource({ autoplay: true });
        const second = controller.recoverOnlinePlaybackSource({ autoplay: true });
        load.finish({ kind: 'ok', audioSrc: streamUrl('two') });

        await expect(first).resolves.toEqual({ recovered: true });
        await expect(second).resolves.toEqual({ recovered: true });
        expect(loadAudioSourceMock).toHaveBeenCalledTimes(1);
    });

    it.each([false, true])('媒体错误恢复在95秒取地址期间服从最新播放意图 %s', async (wantsPlaybackAtCommit) => {
        const { controller, audioRef, shouldAutoPlayRef, pendingResumeTimeRef } = createController(streamUrl('one'));
        const audio = audioRef.current!;
        Object.assign(audio, { error: { code: 2 }, currentTime: 95, paused: true });
        const load = pendingLoad();
        loadAudioSourceMock.mockImplementation(() => load.promise);
        let wantsPlayback = true;
        const skip = vi.fn();
        const handling = handleOnlineMediaFailure({
            audioElement: audio, failedSrc: streamUrl('one'), song, autoplay: true,
            shouldAutoplay: () => wantsPlayback,
            recoverOnlinePlaybackSource: controller.recoverOnlinePlaybackSource, skipAfterPlaybackFailure: skip,
        });
        wantsPlayback = wantsPlaybackAtCommit;
        load.finish({ kind: 'ok', audioSrc: streamUrl('two') });
        await handling;
        expect(shouldAutoPlayRef.current).toBe(wantsPlaybackAtCommit);
        expect(pendingResumeTimeRef.current).toBe(95);
        expect(skip).not.toHaveBeenCalled();
    });

    it('commits a refreshed ReplayGain into the queue as it is now, not as it was at creation', async () => {
        const { controller, persistLastPlaybackCache } = createController(streamUrl('one'));
        // The queue was edited after the controller was built (it captured [song]).
        const editedQueue = [otherSong, song];
        playbackState.playQueue = editedQueue;
        const replayGain = { trackGain: -6 };
        loadAudioSourceMock.mockResolvedValue({ kind: 'ok', audioSrc: streamUrl('two'), replayGain });

        await expect(controller.recoverOnlinePlaybackSource({ failedSrc: streamUrl('one'), autoplay: true, force: true }))
            .resolves.toEqual({ recovered: true });
        const expectedQueue = [otherSong, { ...song, replayGain }];
        expect(setPlayQueueMock).toHaveBeenCalledWith(expectedQueue);
        expect(persistLastPlaybackCache).toHaveBeenCalledWith({ ...song, replayGain }, expectedQueue);
    });

    // Only the entry is refreshed: a song the queue no longer holds (removed by the user, or a mod replaced
    // the queue whole) is not put back in front of it.
    it('writes no queue when the song is no longer in it, and saves the queue as it is now', async () => {
        const { controller, persistLastPlaybackCache } = createController(streamUrl('one'));
        const editedQueue = [otherSong];
        playbackState.playQueue = editedQueue;
        const replayGain = { trackGain: -6 };
        loadAudioSourceMock.mockResolvedValue({ kind: 'ok', audioSrc: streamUrl('two'), replayGain });

        await expect(controller.recoverOnlinePlaybackSource({ failedSrc: streamUrl('one'), autoplay: true, force: true }))
            .resolves.toEqual({ recovered: true });
        expect(setPlayQueueMock).not.toHaveBeenCalled();
        expect(persistLastPlaybackCache).toHaveBeenCalledWith({ ...song, replayGain }, editedQueue);
    });

    it('does not attempt a recovery for a non-online song', async () => {
        const localSong = { ...song, id: 'local-1', sourceRef: undefined, isLocal: true, localRef: { songId: 'local-1' } } as unknown as SongResult;
        const { controller } = createController('blob:folia/local', { currentSong: localSong });

        await expect(controller.recoverOnlinePlaybackSource({ autoplay: true })).resolves.toEqual({ recovered: false });
        expect(loadAudioSourceMock).not.toHaveBeenCalled();
    });

    // The media error alone says only that the file did not play; the address asked for anew says why.
    it('hands on why a new address could not be had, and nothing where none was asked for', async () => {
        const firstUrl = streamUrl('one');
        const { controller } = createController(firstUrl);
        const failure = onlineFailureOf({ operation: 'audio', providerId: 'qq' }, { detail: { case: 'local-service-stopped' } });
        loadAudioSourceMock.mockResolvedValue({ kind: 'unavailable', failure });

        await expect(controller.recoverOnlinePlaybackSource({ failedSrc: firstUrl, autoplay: true }))
            .resolves.toEqual({ recovered: false, failure });
        await expect(controller.recoverOnlinePlaybackSource({ failedSrc: streamUrl('two'), autoplay: true }))
            .resolves.toEqual({ recovered: false });
    });
});
