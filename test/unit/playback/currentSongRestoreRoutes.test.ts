import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlayerState, type LocalSong, type SongResult } from '@/types';
import type { PlaybackSnapshot } from '@/types/appPlayback';
import type { OnlineFailureCaseId } from '@/types/onlineMusic';

// test/unit/playback/currentSongRestoreRoutes.test.ts
// Pins what the routes that bring a remembered song back write for the current song: the restore of
// the last session at launch, the handoff to a rebuilt window, the shared function that fetches the
// song's audio and lyrics again (restorePlaybackSourceForSong), and what the online recovery then
// answers when it compares its song with the key.
// The hooks run without a renderer (plain stand-ins for React's hooks, the real stores); their
// effects are collected and the test runs the one it is about. The cache, the library, the
// Navidrome server and the online services are stubs. No request leaves the test.
// The second half pins the audio address these routes write, per kind of song: where it comes from,
// what happens to the blob URL that was there, when the address counts as fetched, the cover, the
// lyrics, and what a song that cannot be brought back leaves behind.
// The last describe pins the local and Navidrome restores on the HiFi route: no address and no blob
// URL, the track handed to the HiFi service (a stub here) to take over or load at the resume time,
// and the hand-off's position taken from mpv's clock.
// After it: a new window that finds nothing to restore (at launch or from the hand-off) asks the HiFi
// service to stop the track an earlier window left playing in mpv.

const env = vi.hoisted(() => ({
    android: false,
    note: (_label: string) => {},
    effects: [] as Array<() => unknown>,
    cache: new Map<string, unknown>(),
    songs: [] as unknown[],
    replayGain: null as unknown,
    detail: (_label: string) => {},
    /** Local song ids whose file cannot be read. */
    unreadable: new Set<string>(),
    /** What the Navidrome server answers for the song itself. */
    serverSong: null as unknown,
    /** What the audio source answers for a song id; a plain http address when nothing is set. */
    audioResultFor: new Map<string, unknown>(),
    canPlay: true,
    cachedLyrics: null as unknown,
    /** Told by every stub that a restore waits on, with the name of the wait. */
    reached: (_wait: string) => {},
    /** The cover of a local file as the cover cache has it. */
    cachedLocalCover: null as string | null,
    fetchedCover: null as string | null,
    rememberedCover: null as string | null,
    /** The engine the HiFi service picks for a local or Navidrome song. */
    route: 'web' as 'web' | 'hifi',
    /** The songs the HiFi service was asked to route, as `<kind> <song key>`. */
    routesAsked: [] as string[],
    /** What the HiFi service was asked to start, with the Navidrome carrier's data as it was at the call. */
    hifiStarts: [] as Array<{ song: { name: string }; source: Record<string, unknown>; startSec: number; adoptRunning?: boolean; navidromeData?: Record<string, unknown> }>,
    /** Held until it resolves: the first answer about the mpv runtime. */
    hifiRuntimeKnown: Promise.resolve() as Promise<void>,
    /** Whether the player is on the HiFi route, and mpv's position, for the hand-off's capture. */
    onHifiRoute: false,
    hifiPosition: 0,
    /** The reasons the HiFi service was asked to stop a track an earlier window left playing. */
    released: [] as string[],
    /** How often the HiFi service was installed (it then takes its first look at mpv). */
    hifiInstalls: 0,
}));

vi.mock('@capacitor/core', () => ({
    Capacitor: { isNativePlatform: () => env.android, getPlatform: () => env.android ? 'android' : 'web' },
    registerPlugin: () => ({}),
}));

vi.mock('react', () => ({
    useCallback: (callback: unknown) => callback,
    useMemo: (factory: () => unknown) => factory(),
    useRef: (current: unknown) => ({ current }),
    useState: (value: unknown) => [value, vi.fn()],
    useEffect: (effect: () => unknown) => { env.effects.push(effect); },
}));
// A store read as a hook answers from its state at the moment of the call; everything else about
// the stores is real.
vi.mock('zustand', async importOriginal => {
    const { createStore } = await import('zustand/vanilla');
    const build = (initializer: never) => {
        const api = createStore(initializer);
        return Object.assign((selector?: (state: unknown) => unknown) => (selector ? selector(api.getState()) : api.getState()), api);
    };
    return { ...await importOriginal<typeof import('zustand')>(), create: (initializer?: never) => (initializer ? build(initializer) : build) };
});
vi.mock('@/i18n/config', () => ({ default: { t: (key: string) => key, on: () => {}, language: 'en' } }));
vi.mock('@/services/db', () => ({
    getFromCache: async (key: string) => { env.reached(`cache ${key}`); return env.cache.get(key) ?? null; },
    saveToCache: async () => {},
    removeFromCache: async () => {},
    getLocalSongs: async () => { env.reached('library'); return env.songs; },
}));
vi.mock('@/services/coverCache', () => ({
    getCachedCoverUrl: async () => { env.reached('cover cache'); return env.cachedLocalCover; },
    loadCachedOrFetchCover: async () => { env.reached('cover fetch'); return env.fetchedCover; },
}));
vi.mock('@/services/localMusicService', () => ({
    getAudioFromLocalSong: async (song: { id: string }) => {
        env.note(`wait local file ${song.id}`);
        return env.unreadable.has(song.id) ? null : `blob:${song.id}`;
    },
    getFileFromLocalSong: async (song: { id: string }) => {
        env.note(`wait the file itself ${song.id}`);
        return env.unreadable.has(song.id) ? null : { name: `${song.id}.flac` };
    },
    ensureLocalSongCoverAsset: async (song: { id: string }) => { env.detail(`wait cover asset ${song.id}`); return song; },
}));
vi.mock('@/utils/lyrics/localSongLyrics', () => ({
    resolveLocalSongLyrics: async () => { env.reached('local lyrics'); return { lyrics: null, source: null }; },
}));
vi.mock('@/services/localLibraryEntityRepository', () => ({
    getLocalLibraryCatalogSnapshot: async () => { env.reached('catalog'); return { entities: [], assignments: [] }; },
}));
vi.mock('@/services/navidromeService', () => ({
    getNavidromeConfig: () => ({ serverUrl: 'https://navi.test' }),
    isNavidromeEnabled: () => true,
    navidromeApi: {
        getStreamUrl: (_config: unknown, id: string, format?: string) => `https://navi.test/stream/${id}${format ? `?format=${format}` : ''}`,
        getSong: async (_config: unknown, id: string) => { env.note(`wait navidrome song ${id}`); return env.serverSong; },
    },
}));
// The HiFi service: which engine a song plays on, the start of a track on mpv (recorded), the wait for
// the first answer about the runtime, and the route and position the hand-off's capture reads.
vi.mock('@/utils/appNavidromeLyrics', () => ({
    hydrateNavidromeLyricPayload: async () => {},
    resolvePreferredNavidromeLyrics: async () => { env.reached('navidrome lyrics'); return null; },
}));
vi.mock('@/services/onlinePlayback', () => ({
    applyOnlineAudioSourceMetadata: (song: object, replayGain: unknown) => (replayGain ? { ...song, replayGain } : song),
    loadOnlineSongAudioSource: async (song: { id: string }) => {
        env.note(`wait audio source ${song.id}`);
        return env.audioResultFor.get(song.id) ?? { kind: 'ok', audioSrc: `https://audio.test/${song.id}`, replayGain: env.replayGain };
    },
}));
vi.mock('@/utils/onlineLyricsState', () => ({
    loadOnlineLyricsState: async (song: { id: string }) => { env.note(`wait lyrics state ${song.id}`); return { lyricsSource: 'online' }; },
    resolveOnlineLyrics: (_state: unknown, lyrics: unknown) => lyrics,
}));
vi.mock('@/services/onlineMusic/omni', () => ({
    omni: {
        canPlaySong: () => env.canPlay,
        getProviderLabel: (id: string) => id,
        getLyrics: async (song: { id: string }) => { env.note(`wait lyrics ${song.id}`); return { lyrics: null, isPureMusic: true }; },
    },
}));
vi.mock('@/services/onlineMusic/resourceCache', () => ({
    getCachedSongCoverUrl: async () => { env.reached('remembered cover'); return env.rememberedCover; },
    getSongCacheWithLegacyMigration: async () => { env.reached('cached lyrics'); return env.cachedLyrics; },
}));
vi.mock('@/services/onlineMusic/songMetadata', () => ({ getSongCoverUrl: () => null }));
vi.mock('@/services/prefetchService', () => ({ prefetchNearbySongs: vi.fn() }));

const { restorePlaybackSourceForSong } = await import('@/components/app/playback/restore/restorePlaybackSource');
const { createOnlineRecoveryController } = await import('@/components/app/playback/restore/createOnlineRecoveryController');
const { useSessionRestoreController } = await import('@/components/app/playback/restore/useSessionRestoreController');
const { usePlaybackRuntimeRefs } = await import('@/components/app/playback/usePlaybackRuntimeRefs');
const { usePlaybackStore } = await import('@/stores/usePlaybackStore');
const { askedSongKeyRef, askForSong, dropPlaysInFlight, makeSongCurrent, startPlay, startRestore } = await import('@/components/app/playback/currentSong');
const { useOnlineProviderAccountStore } = await import('@/stores/useOnlineProviderAccountStore');
const { useStatusMessageStore } = await import('@/stores/useStatusMessageStore');
const { useAudioSettingsStore } = await import('@/stores/useAudioSettingsStore');
const { setAndroidResumeEligibility, canResumeAndroidOnLaunch } = await import('@/android/nativeBridge');
const { prefetchNearbySongs } = await import('@/services/prefetchService');
const { clearPlaybackRepresentationsForTests, registerPlaybackRepresentation } = await import('@/services/playbackRecovery/representationRegistry');
const { buildLocalSourceRevision } = await import('@/services/playbackRecovery/sourceRevision');
const { resetPlaybackStore, watchCurrentSong } = await import('./currentSongWatch');
const { replacePlayQueue } = await import('@/stores/usePlaybackStore');
const { noteWholeQueueWrite } = await import('@/services/wholeQueueWrites');
const { onlineFailureOf } = await import('@/services/onlineMusic/failure/onlineFailureCase');
const unavailable = (caseId: OnlineFailureCaseId = 'no-audio') => ({
    kind: 'unavailable', failure: onlineFailureOf({ operation: 'audio', providerId: 'bodian' }, { detail: { case: caseId } }),
});

const onlineSong: SongResult = {
    id: 'x1', name: 'X', artists: [], album: { id: '', name: '' }, durationMs: 1000,
    sourceRef: { kind: 'online', providerId: 'bodian', mediaId: 'x1' },
};
const otherSong: SongResult = { ...onlineSong, id: 'y1', name: 'Y', sourceRef: { kind: 'online', providerId: 'bodian', mediaId: 'y1' } };
const localRecord = {
    id: 'l1', fileName: 'L.mp3', filePath: 'Music/L.mp3', title: 'L', titleOrigin: 'import',
    importedMetadata: { title: 'L', titleSource: 'filename', artistNames: [] },
    duration: 100, fileSize: 1, fileLastModified: 1, mimeType: 'audio/mpeg', addedAt: 1, folderName: 'Music',
} as unknown as LocalSong;
const localSong = {
    id: 'l1', name: 'L (remembered)', artists: [], album: { id: 0, name: '' }, durationMs: 100,
    isLocal: true, localRef: { songId: 'l1' }, sourceRef: { kind: 'local', mediaId: 'l1' },
} as unknown as SongResult;
const navidromeSong = {
    id: 'n1', name: 'N', artists: [], album: { id: 0, name: '' }, durationMs: 1000,
    isNavidrome: true, sourceRef: { kind: 'navidrome', mediaId: 'n1' },
    navidromeData: { id: 'n1', name: 'N', navidromeData: { id: 'n1' } },
} as unknown as SongResult;

beforeEach(() => {
    env.android = false;
    setAndroidResumeEligibility(false);
    resetPlaybackStore();
    env.effects.length = 0;
    env.cache.clear();
    env.songs = [localRecord];
    env.replayGain = null;
    env.unreadable.clear();
    env.serverSong = null;
    env.audioResultFor.clear();
    env.canPlay = true;
    env.cachedLyrics = null;
    env.reached = () => {};
    env.cachedLocalCover = null;
    env.fetchedCover = null;
    env.rememberedCover = null;
    useAudioSettingsStore.setState({ autoPlayOnLaunch: false });
    vi.mocked(prefetchNearbySongs).mockClear();
    clearPlaybackRepresentationsForTests();
    useStatusMessageStore.setState({ message: null });
});
afterEach(() => {
    env.note = () => {};
    env.detail = () => {};
    vi.restoreAllMocks();
    resetPlaybackStore();
    vi.unstubAllGlobals();
});

function watchWithRefs({ address = false } = {}) {
    const refs = usePlaybackRuntimeRefs();
    const watch = watchCurrentSong(refs.currentSongRef, address ? refs : undefined);
    env.note = label => { watch.note(label); env.reached(label); };
    env.detail = label => { watch.detail(label); env.reached(label); };
    env.effects.length = 0;
    return { refs, watch, setLyrics: (lyrics: unknown) => watch.note(`lyrics=${lyrics ? 'set' : 'null'}`) };
}
const effectNaming = (text: string) => {
    const found = env.effects.filter(effect => String(effect).includes(text));
    expect(found).toHaveLength(1);
    return found[0];
};
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

const sourceParams = (refs: ReturnType<typeof usePlaybackRuntimeRefs>, setLyrics: (lyrics: unknown) => void, queue: SongResult[]) => ({
    audioQuality: 'high',
    blobUrlRef: refs.blobUrlRef,
    currentOnlineAudioUrlFetchedAtRef: refs.currentOnlineAudioUrlFetchedAtRef,
    setLyrics,
    queue,
    // Taken as the two routes take it: once the song is current, before the restore's first wait.
    stillWanted: startRestore(),
} as never);

/** The online recovery, built as App builds it: from the store's song. */
const recoveryFor = (audioSrc: string) => createOnlineRecoveryController({
    audioQuality: 'high',
    currentSong: usePlaybackStore.getState().currentSong,
    audioSrc,
    audioRef: {
        current: {
            currentTime: 3,
            currentSrc: audioSrc,
            load: () => env.note('load'),
            play: async () => env.note('play'),
        },
    },
    blobUrlRef: { current: null },
    shouldAutoPlayRef: { current: false },
    pendingResumeTimeRef: { current: null },
    onlinePlaybackRecoveryRef: { current: new Map() },
    lastAudioRecoverySourceRef: { current: null },
    currentOnlineAudioUrlFetchedAtRef: { current: null },
    persistLastPlaybackCache: vi.fn(async () => undefined),
    onlineAudioUrlTtlMs: 60_000,
    onlineAudioUrlRefreshBufferMs: 5_000,
} as never);

describe('fetching a remembered song\'s source again (restorePlaybackSourceForSong)', () => {
    it('online: only patches the song it was given, and the key is not touched', async () => {
        const { refs, watch, setLyrics } = watchWithRefs();
        makeSongCurrent(onlineSong);
        env.replayGain = { trackGain: -3 };
        watch.take();

        await restorePlaybackSourceForSong(onlineSong, sourceParams(refs, setLyrics, [onlineSong]));

        expect(watch.take()).toEqual([
            'cover=null key=online:bodian:x1',
            'wait lyrics state x1 | song=X key=online:bodian:x1',
            'song~X key=online:bodian:x1',
            'wait audio source x1 | song=X key=online:bodian:x1',
            'audio=https://audio.test/x1 key=online:bodian:x1',
            'song~X key=online:bodian:x1',
            'wait lyrics x1 | song=X key=online:bodian:x1',
            'song~X key=online:bodian:x1',
            'lyrics=null | song=X key=online:bodian:x1',
        ]);
        expect(usePlaybackStore.getState().currentSong).toMatchObject({
            id: 'x1', onlineLyricsState: { lyricsSource: 'online' }, replayGain: { trackGain: -3 }, isPureMusic: true,
        });
    });

    it('online: writes nothing when another song is the one asked for', async () => {
        const { refs, watch, setLyrics } = watchWithRefs();
        makeSongCurrent(otherSong);
        env.replayGain = { trackGain: -3 };
        watch.take();

        await expect(restorePlaybackSourceForSong(onlineSong, sourceParams(refs, setLyrics, [onlineSong]))).resolves.toBe('stale');

        expect(watch.take()).toEqual([]);
        expect(usePlaybackStore.getState().currentSong).toBe(otherSong);
    });

    it('Navidrome: shows the rebuilt song in the place of the remembered one, and the key stays on it', async () => {
        const { refs, watch, setLyrics } = watchWithRefs();
        makeSongCurrent(navidromeSong);
        watch.take();

        await restorePlaybackSourceForSong(navidromeSong, sourceParams(refs, setLyrics, [navidromeSong]));

        expect(watch.take()).toEqual([
            'cover=null key=navidrome:n1',
            'wait navidrome song n1 | song=N key=navidrome:n1',
            'audio=https://navi.test/stream/n1 key=navidrome:n1',
            'lyrics=null | song=N key=navidrome:n1',
            'song=N key=navidrome:n1',
        ]);
        expect(refs.currentSongRef.current).toBe('navidrome:n1');
        expect(usePlaybackStore.getState().currentSong?.playbackSourceRevision).toEqual(expect.any(String));
    });

    it('a local file: shows the rebuilt song in the place of the remembered one, and the key stays on it', async () => {
        const { refs, watch, setLyrics } = watchWithRefs();
        makeSongCurrent(localSong);
        watch.take();

        await restorePlaybackSourceForSong(localSong, sourceParams(refs, setLyrics, [localSong]));

        expect(watch.take()).toEqual([
            'cover=null key=local:l1',
            'wait local file l1 | song=L (remembered) key=local:l1',
            'song=L key=local:l1',
            'audio=blob:l1 key=local:l1',
            'lyrics=null | song=L key=local:l1',
            'cover=null key=local:l1',
        ]);
    });

    it('a local file found again under another id: the key follows the rebuilt song', async () => {
        const { refs, watch, setLyrics } = watchWithRefs();
        // Remembered under an id the library no longer has; found by its title and length.
        const remembered = { ...localSong, id: 'gone', name: 'L', localRef: { songId: 'gone' }, sourceRef: { kind: 'local', mediaId: 'gone' } } as unknown as SongResult;
        makeSongCurrent(remembered);
        watch.take();

        await restorePlaybackSourceForSong(remembered, sourceParams(refs, setLyrics, [remembered]));

        expect(watch.take().slice(0, 3)).toEqual([
            'cover=null key=local:gone',
            'wait local file l1 | song=L key=local:gone',
            'song=L key=local:l1',
        ]);
        expect(refs.currentSongRef.current).toBe('local:l1');
    });

    it('a local file: writes nothing when another song was asked for in the meantime, and that ask keeps the key', async () => {
        const { refs, watch, setLyrics } = watchWithRefs();
        makeSongCurrent(localSong);
        // A play of another song has asked for it and is still waiting to show it.
        askForSong(otherSong);
        watch.take();

        await expect(restorePlaybackSourceForSong(localSong, sourceParams(refs, setLyrics, [localSong]))).resolves.toBe('stale');

        expect(watch.take()).toEqual([]);
        expect(refs.currentSongRef.current).toBe('online:bodian:y1');
    });
});

describe('restoring the last session and the current song', () => {
    const restoreLastSession = (
        refs: ReturnType<typeof usePlaybackRuntimeRefs>,
        setLyrics: (lyrics: unknown) => void,
        persistLastPlaybackCache: () => Promise<void> = async () => undefined,
    ) => {
        env.cache.set('last_song', onlineSong);
        env.cache.set('last_queue', [onlineSong, otherSong]);
        useSessionRestoreController({
            blobUrlRef: refs.blobUrlRef,
            currentOnlineAudioUrlFetchedAtRef: refs.currentOnlineAudioUrlFetchedAtRef,
            setLyrics,
            restoreCachedThemeForSong: vi.fn(async () => 'none'),
            persistLastPlaybackCache,

            loadLocalSongs: vi.fn(async () => undefined),
            loadLocalPlaylists: vi.fn(async () => undefined),
            shouldAutoPlayRef: refs.shouldAutoPlay,
        } as never);
        vi.spyOn(console, 'log').mockImplementation(() => {});
        // The effect that reads the remembered song from the cache: the only one that names it.
        return effectNaming('last_song');
    };

    it.each([
        [true, false, true, true],
        [true, true, true, true],
        [false, false, true, false],
        [false, true, true, false],
        [true, false, false, false],
        [true, true, false, true],
    ])('Android启动恢复：开关=%s 原生可续播=%s 人工新启动=%s 自动播放=%s', async (enabled, resumeEligible, explicitLaunch, expected) => {
        env.android = true;
        setAndroidResumeEligibility(resumeEligible, explicitLaunch);
        const { refs, setLyrics } = watchWithRefs();
        useAudioSettingsStore.setState({ autoPlayOnLaunch: enabled });

        restoreLastSession(refs, setLyrics)();
        await settle();

        expect(usePlaybackStore.getState().audioSrc).toBe('https://audio.test/x1');
        expect(refs.shouldAutoPlay.current).toBe(expected);
        if (explicitLaunch && !resumeEligible) expect(canResumeAndroidOnLaunch()).toBe(false);
    });

    it('人工启动没有可恢复歌曲时也消费许可，不把许可留给之后的恢复', async () => {
        env.android = true;
        setAndroidResumeEligibility(false, true);
        const { refs, setLyrics } = watchWithRefs();
        const restore = restoreLastSession(refs, setLyrics);
        env.cache.delete('last_song');
        useAudioSettingsStore.setState({ autoPlayOnLaunch: true });

        restore();
        await settle();

        expect(refs.shouldAutoPlay.current).toBe(false);
        expect(canResumeAndroidOnLaunch()).toBe(false);
    });

    it('人工启动恢复等待音源时的新暂停意图不会在恢复完成后再次武装', async () => {
        env.android = true;
        setAndroidResumeEligibility(false, true);
        const { refs, setLyrics } = watchWithRefs();
        useAudioSettingsStore.setState({ autoPlayOnLaunch: true });
        env.reached = wait => { if (wait.startsWith('wait audio source')) refs.shouldAutoPlay.current = false; };

        restoreLastSession(refs, setLyrics)();
        await settle();

        expect(usePlaybackStore.getState().audioSrc).toBe('https://audio.test/x1');
        expect(refs.shouldAutoPlay.current).toBe(false);
        expect(canResumeAndroidOnLaunch()).toBe(false);
    });

    it('人工启动读取上次队列期间按下媒体暂停键，仍准备音源并保持暂停', async () => {
        env.android = true;
        setAndroidResumeEligibility(false, true);
        const { refs, setLyrics } = watchWithRefs();
        useAudioSettingsStore.setState({ autoPlayOnLaunch: true });
        env.reached = wait => {
            if (wait !== 'cache last_queue') return;
            // 此时音源尚未就绪，媒体键的暂停动作已同步写入本次会话的播放状态。
            refs.shouldAutoPlay.current = false;
            usePlaybackStore.getState().setPlayerState(PlayerState.PAUSED);
        };

        restoreLastSession(refs, setLyrics)();
        await settle();

        expect(usePlaybackStore.getState().audioSrc).toBe('https://audio.test/x1');
        expect(usePlaybackStore.getState().playerState).toBe(PlayerState.PAUSED);
        expect(refs.shouldAutoPlay.current).toBe(false);
    });

    it('gives up when a song was asked for while the remembered one was being read', async () => {
        const { refs, watch, setLyrics } = watchWithRefs();
        const restore = restoreLastSession(refs, setLyrics);
        // Asked for from inside the read, not before the restore starts: a check made before the
        // reads would not see it.
        env.reached = wait => { if (wait === 'cache last_song') askForSong(otherSong); };

        restore();
        await settle();

        expect(watch.take()).toEqual([]);
        expect(refs.currentSongRef.current).toBe('online:bodian:y1');
    });

    it.each(['cache last_queue', 'wait audio source x1'])('启动等待 %s 时新点播已开始取源，旧歌不得抢播', async step => {
        env.android = true;
        setAndroidResumeEligibility(false, true);
        useAudioSettingsStore.setState({ autoPlayOnLaunch: true });
        const { refs, watch, setLyrics } = watchWithRefs();
        const { activeProviderId } = useOnlineProviderAccountStore.getState();
        let pendingPlay: (() => boolean) | undefined;
        env.reached = wait => {
            if (wait !== step) return;
            // 点播先 startPlay，等新歌地址返回才 askForSong。让旧恢复在这段等待中先完成。
            pendingPlay = startPlay();
            useOnlineProviderAccountStore.setState({ activeProviderId: 'netease' });
            watch.take();
        };
        try {
            restoreLastSession(refs, setLyrics)();
            await settle();

            expect(pendingPlay?.()).toBe(true);
            expect(useOnlineProviderAccountStore.getState().activeProviderId).toBe('netease');
            expect(usePlaybackStore.getState().audioSrc).toBeNull();
            expect(watch.take()).toEqual([]);
            expect(prefetchNearbySongs).not.toHaveBeenCalled();
            if (step === 'cache last_queue') expect(refs.shouldAutoPlay.current).toBe(false);
        } finally {
            useOnlineProviderAccountStore.setState({ activeProviderId });
        }
    });

    it('启动重建混合队列期间切歌，不用上次会话覆盖新歌的播放记录', async () => {
        const { refs, setLyrics } = watchWithRefs();
        const persistLastPlaybackCache = vi.fn(async () => undefined);
        const restore = restoreLastSession(refs, setLyrics, persistLastPlaybackCache);
        env.cache.set('last_queue', [onlineSong, localSong]);
        env.reached = wait => {
            if (wait === 'catalog') makeSongCurrent(otherSong);
        };

        restore();
        await settle();

        expect(refs.currentSongRef.current).toBe('online:bodian:y1');
        expect(persistLastPlaybackCache).not.toHaveBeenCalled();
        expect(prefetchNearbySongs).not.toHaveBeenCalled();
    });

    it.each(['cache last_queue', 'catalog', 'save'])('启动恢复等待 %s 时切换平台，不重新加载已清空的旧会话', async step => {
        env.android = true;
        setAndroidResumeEligibility(false, true);
        useAudioSettingsStore.setState({ autoPlayOnLaunch: true });
        const { refs, setLyrics } = watchWithRefs();
        const persistLastPlaybackCache = vi.fn(async () => env.reached('save'));
        const restore = restoreLastSession(refs, setLyrics, persistLastPlaybackCache);
        if (step !== 'cache last_queue') env.cache.set('last_queue', [onlineSong, localSong]);
        env.reached = wait => {
            if (wait !== step) return;
            // 与切换平台的清空动作一致。此时歌曲标识在清空前后都可能为空。
            dropPlaysInFlight();
            makeSongCurrent(null);
        };

        restore();
        await settle();

        expect(refs.currentSongRef.current).toBeNull();
        expect(usePlaybackStore.getState().audioSrc).toBeNull();
        expect(usePlaybackStore.getState().playQueue).toEqual([]);
        expect(refs.shouldAutoPlay.current).toBe(false);
        expect(persistLastPlaybackCache).toHaveBeenCalledTimes(step === 'save' ? 1 : 0);
        expect(prefetchNearbySongs).not.toHaveBeenCalled();
    });

    it('does not leave the intent to play standing when no source lands for the remembered song', async () => {
        const { refs, setLyrics } = watchWithRefs();
        useAudioSettingsStore.setState({ autoPlayOnLaunch: true });
        // The remembered song has no address any more: the restore answers no, without throwing.
        env.audioResultFor.set('x1', unavailable());

        restoreLastSession(refs, setLyrics)();
        await settle();

        expect(refs.currentSongRef.current).toBe('online:bodian:x1');
        expect(usePlaybackStore.getState().audioSrc).toBeNull();
        expect(refs.shouldAutoPlay.current).toBe(false);
    });

    it('leaves the intent to play and the prefetch to the play that overtook the restore', async () => {
        const { refs, setLyrics } = watchWithRefs();
        useAudioSettingsStore.setState({ autoPlayOnLaunch: true });
        // Another song is asked for while the remembered one's address is fetched, as its play does.
        env.reached = wait => {
            if (!wait.startsWith('wait audio source')) return;
            askForSong(otherSong);
            refs.shouldAutoPlay.current = true;
        };

        restoreLastSession(refs, setLyrics)();
        await settle();

        expect(refs.currentSongRef.current).toBe('online:bodian:y1');
        expect(refs.shouldAutoPlay.current).toBe(true);
        expect(prefetchNearbySongs).not.toHaveBeenCalled();
    });

    it('leaves the intent to play, the prefetch and the message to a play of the SAME song that overtook the restore', async () => {
        const { refs, setLyrics } = watchWithRefs();
        // The restore itself would find no address and say so.
        env.audioResultFor.set('x1', unavailable());
        // The remembered song is played from a list while its address is fetched, as its play does.
        env.reached = wait => {
            if (!wait.startsWith('wait audio source')) return;
            askForSong(onlineSong);
            refs.shouldAutoPlay.current = true;
        };

        restoreLastSession(refs, setLyrics)();
        await settle();

        expect(refs.shouldAutoPlay.current).toBe(true);
        expect(prefetchNearbySongs).not.toHaveBeenCalled();
        expect(useStatusMessageStore.getState().message).toBeNull();
    });

    it.each([
        ['https://audio.test/x1?renewed=1', []],
        ['https://audio.test/x1', ['load | song=X key=online:bodian:x1', 'play | song=X key=online:bodian:x1']],
    ] as const)('makes the remembered song current, so the online recovery takes a fresh address for it (%s)', async (src, mediaCalls) => {
        const { refs, watch, setLyrics } = watchWithRefs();
        restoreLastSession(refs, setLyrics)();
        await settle();

        expect(watch.take()).toEqual([
            'song=X key=online:bodian:x1',
            'queue=[X,Y] key=online:bodian:x1',
            'cover=null key=online:bodian:x1',
            'wait lyrics state x1 | song=X key=online:bodian:x1',
            'song~X key=online:bodian:x1',
            'wait audio source x1 | song=X key=online:bodian:x1',
            'audio=https://audio.test/x1 key=online:bodian:x1',
            'wait lyrics x1 | song=X key=online:bodian:x1',
            'song~X key=online:bodian:x1',
            'lyrics=null | song=X key=online:bodian:x1',
        ]);
        expect(refs.currentSongRef.current).toBe('online:bodian:x1');

        // The restored song's address stops working: the recovery fetches a new one, compares its
        // song with the key, and keeps the new address.
        // 新地址交给切源逻辑，地址不变时则需要在同一播放器上主动重载并起播。
        env.audioResultFor.set('x1', { kind: 'ok', audioSrc: src });
        const recovery = recoveryFor('https://audio.test/x1');
        await expect(recovery.recoverOnlinePlaybackSource({ failedSrc: 'https://audio.test/x1', autoplay: true })).resolves.toEqual({ recovered: true });
        expect(watch.take()).toEqual([
            'wait audio source x1 | song=X key=online:bodian:x1',
            `audio=${src} key=online:bodian:x1`,
            ...mediaCalls,
        ]);
    });
});

describe('the online recovery and the key', () => {
    it('throws a fresh address away when the key is another song\'s', async () => {
        const { watch } = watchWithRefs();
        usePlaybackStore.setState({ currentSong: onlineSong, playQueue: [onlineSong] });
        askForSong(otherSong);
        const recovery = recoveryFor('https://audio.test/old');

        await expect(recovery.recoverOnlinePlaybackSource({ failedSrc: 'https://audio.test/old', autoplay: true })).resolves.toEqual({ recovered: false, stale: true });

        expect(watch.take().filter(line => !line.startsWith('wait'))).toEqual([]);
    });

    it('takes the fresh address and patches the song when the key is its song\'s, and does not write the key', async () => {
        const { watch } = watchWithRefs();
        usePlaybackStore.setState({ currentSong: onlineSong, playQueue: [onlineSong] });
        env.replayGain = { trackGain: -3 };
        askForSong(onlineSong);
        const recovery = recoveryFor('https://audio.test/old');

        await expect(recovery.recoverOnlinePlaybackSource({ failedSrc: 'https://audio.test/old', autoplay: true })).resolves.toEqual({ recovered: true });

        expect(watch.take().map(line => line.replace(/ key=.*$/, ''))).toEqual([
            'wait audio source x1 | song=X',
            'song~X',
            'queue=[X]',
            'audio=https://audio.test/x1',
        ]);
        expect(askedSongKeyRef.current).toBe('online:bodian:x1');
        expect(usePlaybackStore.getState().currentSong).toMatchObject({ id: 'x1', replayGain: { trackGain: -3 } });
    });
});

describe('the audio address a restore writes, per kind of song', () => {
    const status = () => useStatusMessageStore.getState().message;
    const representation = (songKey: string, sourceRevision: string) => ({
        songKey, sourceRevision, representationId: 'transcoded', url: `blob:transcoded-${songKey}`,
    } as never);
    /** A restore of `song` into a player that still holds a blob URL and a fetch time. */
    const restore = async (song: SongResult) => {
        const { refs, watch, setLyrics } = watchWithRefs({ address: true });
        makeSongCurrent(song);
        refs.blobUrlRef.current = 'blob:before';
        refs.currentOnlineAudioUrlFetchedAtRef.current = 777;
        watch.take();
        const restored = await restorePlaybackSourceForSong(song, sourceParams(refs, setLyrics, [song]));
        return { refs, restored, log: watch.take() };
    };

    beforeEach(() => {
        vi.spyOn(Date, 'now').mockReturnValue(5000);
        vi.spyOn(URL, 'revokeObjectURL').mockImplementation(url => env.detail(`revoke ${url}`));
        vi.spyOn(console, 'warn').mockImplementation(() => {});
    });

    it('Navidrome: the stream address with no fetch time, the server\'s gain, the cover, the revision; a copy the browser can play is not looked for', async () => {
        const song = structuredClone(navidromeSong) as SongResult & { navidromeData: { navidromeData: Record<string, unknown> } };
        song.navidromeData.navidromeData.coverArtUrl = 'https://navi.test/cover/n1';
        env.serverSong = { replayGain: { trackGain: -4 } };
        registerPlaybackRepresentation(representation('navidrome:n1', 'n1:::1000:https://navi.test/stream/n1'));

        const { restored, log } = await restore(song);

        expect(log).toEqual([
            'cover=null key=navidrome:n1',
            'wait navidrome song n1 | song=N key=navidrome:n1',
            'audio=https://navi.test/stream/n1 key=navidrome:n1 blobRef=blob:before fetchedAt=null',
            'cover=https://navi.test/cover/n1 key=navidrome:n1',
            'lyrics=null | song=N key=navidrome:n1',
            'song=N key=navidrome:n1',
        ]);
        expect(restored).toBe('restored');
        expect(song.navidromeData.navidromeData.replayGain).toEqual({ trackGain: -4 });
        expect(usePlaybackStore.getState().currentSong?.playbackSourceRevision).toBe('n1:::1000:https://navi.test/stream/n1');
    });

    it('a local file: the blob URL that was there is revoked at once, the new one has no fetch time; a copy the browser can play is not looked for', async () => {
        registerPlaybackRepresentation(representation('local:l1', buildLocalSourceRevision(localRecord)));

        const { refs, restored, log } = await restore(localSong);

        expect(log).toEqual([
            'cover=null key=local:l1',
            'wait local file l1 | song=L (remembered) key=local:l1',
            'wait cover asset l1',
            'song=L key=local:l1',
            'revoke blob:before',
            'audio=blob:l1 key=local:l1 blobRef=blob:l1 fetchedAt=null',
            'lyrics=null | song=L key=local:l1',
            'cover=null key=local:l1',
        ]);
        expect(restored).toBe('restored');
        expect(refs.blobUrlRef.current).toBe('blob:l1');
    });

    it('a local file that cannot be read, or is no longer in the library: no address, and the listener is told which', async () => {
        env.unreadable.add('l1');
        const unreadable = await restore(localSong);
        expect(unreadable.log.filter(line => /^(audio|song|revoke)/.test(line))).toEqual([]);
        expect(unreadable.restored).toBe('failed');
        expect(status()).toMatchObject({ type: 'info', text: 'status.localFileReauthorize' });

        env.songs = [];
        const gone = await restore(localSong);
        expect(gone.log.filter(line => /^(audio|song|revoke|wait local)/.test(line))).toEqual([]);
        expect(gone.restored).toBe('failed');
        expect(status()).toMatchObject({ type: 'info', text: 'status.localSongNotInLibrary' });
    });

    it('online, an http address: it counts as fetched now, and the blob URL that was there stays', async () => {
        const { log } = await restore(onlineSong);

        expect(log.filter(line => /^(audio|revoke)/.test(line))).toEqual([
            'audio=https://audio.test/x1 key=online:bodian:x1 blobRef=blob:before fetchedAt=5000',
        ]);
    });

    it('online, an address that is neither a blob nor http: it counts as fetched now too', async () => {
        env.audioResultFor.set('x1', { kind: 'ok', audioSrc: 'folia-ytm://audio/x1?k=one' });

        const { log } = await restore(onlineSong);

        expect(log.filter(line => /^(audio|revoke)/.test(line))).toEqual([
            'audio=folia-ytm://audio/x1?k=one key=online:bodian:x1 blobRef=blob:before fetchedAt=5000',
        ]);
    });

    it('online, a copy from the media cache: the blob URL that was there is revoked at once, the copy has no fetch time', async () => {
        env.audioResultFor.set('x1', { kind: 'ok', audioSrc: 'blob:copy-x1', blobUrl: 'blob:copy-x1' });

        const { log } = await restore(onlineSong);

        expect(log.filter(line => /^(audio|revoke)/.test(line))).toEqual([
            'revoke blob:before',
            'audio=blob:copy-x1 key=online:bodian:x1 blobRef=blob:copy-x1 fetchedAt=null',
        ]);
    });

    it('online, a song its platform cannot play: the address is not asked for, and the listener is told', async () => {
        env.canPlay = false;

        const { restored, log } = await restore(onlineSong);

        expect(log).toEqual([
            'cover=null key=online:bodian:x1',
            'wait lyrics state x1 | song=X key=online:bodian:x1',
            'song~X key=online:bodian:x1',
        ]);
        expect(restored).toBe('failed');
        expect(status()).toMatchObject({ type: 'error', text: 'status.playbackFailed' });
    });

    it('online, an address that is refused: no address is written, and what went wrong is said, with no button', async () => {
        const said: string[] = [];
        for (const caseId of ['preview-only', 'sign-in-needed', 'subscription-required', 'region-restricted', 'unreachable', 'unknown'] as const) {
            env.audioResultFor.set('x1', unavailable(caseId));
            const { restored, log } = await restore(onlineSong);
            expect(log.filter(line => /^(audio|revoke)/.test(line))).toEqual([]);
            expect(restored).toBe('failed');
            expect(status()?.onAction).toBeUndefined();
            said.push(`${status()?.text} ${status()?.note ?? '-'}`);
        }

        expect(said).toEqual([
            'status.songPreviewOnly -', 'failure.signInNeeded failure.noteSignIn', 'status.songSubscriptionRequired -', 'status.songRegionRestricted -',
            'failure.unreachable failure.noteCheckNetwork', 'status.playbackFailed failure.noteUnknown',
        ]);
    });

    it('online, lyrics kept in the cache are used and the platform is not asked for them', async () => {
        env.cachedLyrics = { lines: [{ fullText: 'la', startTime: 0, endTime: 1, words: [] }] };

        const { log } = await restore(onlineSong);

        expect(log.slice(-3)).toEqual([
            'audio=https://audio.test/x1 key=online:bodian:x1 blobRef=blob:before fetchedAt=5000',
            'song~X key=online:bodian:x1',
            'lyrics=set | song=X key=online:bodian:x1',
        ]);
    });
});

describe('the audio address the online recovery writes', () => {
    const recover = async (result: unknown) => {
        const blobUrlRef = { current: 'blob:before' as string | null };
        const currentOnlineAudioUrlFetchedAtRef = { current: 777 as number | null };
        const shouldAutoPlayRef = { current: false };
        const pendingResumeTimeRef = { current: null as number | null };
        askForSong(onlineSong);
        usePlaybackStore.setState({ currentSong: onlineSong, playQueue: [onlineSong] });
        const watch = watchCurrentSong(askedSongKeyRef, { blobUrlRef, currentOnlineAudioUrlFetchedAtRef });
        env.note = watch.note;
        env.detail = watch.detail;
        env.audioResultFor.set('x1', result);
        const recovery = createOnlineRecoveryController({
            audioQuality: 'high',
            currentSong: onlineSong,
            audioSrc: 'https://audio.test/old',
            audioRef: { current: { currentTime: 3, currentSrc: 'https://audio.test/old' } },
            blobUrlRef,
            shouldAutoPlayRef,
            pendingResumeTimeRef,
            onlinePlaybackRecoveryRef: { current: new Map() },
            lastAudioRecoverySourceRef: { current: null },
            currentOnlineAudioUrlFetchedAtRef,
            persistLastPlaybackCache: vi.fn(async () => undefined),
            onlineAudioUrlTtlMs: 60_000,
            onlineAudioUrlRefreshBufferMs: 5_000,
        } as never);
        const outcome = await recovery.recoverOnlinePlaybackSource({ failedSrc: 'https://audio.test/old', autoplay: true });
        return { recovered: outcome.recovered, outcome, log: watch.take(), blobUrlRef, shouldAutoPlayRef, pendingResumeTimeRef };
    };

    beforeEach(() => {
        vi.spyOn(Date, 'now').mockReturnValue(5000);
        vi.spyOn(URL, 'revokeObjectURL').mockImplementation(url => env.detail(`revoke ${url}`));
    });

    it('a copy from the media cache: the blob URL that was there is revoked at once, the copy has no fetch time, and playback goes on from where it was', async () => {
        const { recovered, log, shouldAutoPlayRef, pendingResumeTimeRef } = await recover({ kind: 'ok', audioSrc: 'blob:copy-x1', blobUrl: 'blob:copy-x1' });

        expect(log).toEqual([
            'wait audio source x1 | song=X key=online:bodian:x1',
            'revoke blob:before',
            'audio=blob:copy-x1 key=online:bodian:x1 blobRef=blob:copy-x1 fetchedAt=null',
        ]);
        expect([recovered, shouldAutoPlayRef.current, pendingResumeTimeRef.current]).toEqual([true, true, 3]);
    });

    it('an address that is not a blob, http or not: it counts as fetched now, and no blob URL is left to hand over', async () => {
        const http = await recover({ kind: 'ok', audioSrc: 'https://audio.test/new' });
        expect(http.log.slice(1)).toEqual([
            'revoke blob:before',
            'audio=https://audio.test/new key=online:bodian:x1 blobRef=null fetchedAt=5000',
        ]);

        const other = await recover({ kind: 'ok', audioSrc: 'folia-ytm://audio/x1?k=two' });
        expect(other.log.slice(1)).toEqual([
            'revoke blob:before',
            'audio=folia-ytm://audio/x1?k=two key=online:bodian:x1 blobRef=null fetchedAt=5000',
        ]);
    });

    it('an address that is refused: nothing is written, the blob URL that was there stays, and why is handed on', async () => {
        const { recovered, outcome, log, blobUrlRef, shouldAutoPlayRef } = await recover(unavailable('sign-in-needed'));

        expect(log).toEqual(['wait audio source x1 | song=X key=online:bodian:x1']);
        expect([recovered, blobUrlRef.current, shouldAutoPlayRef.current]).toEqual([false, 'blob:before', false]);
        expect(outcome).toMatchObject({ failure: { case: 'sign-in-needed' } });
    });
});

describe('a restore that is overtaken', () => {
    const coverMatchedOnline = { ...localRecord, useOnlineCover: true, onlineMetadata: { coverUrl: 'https://cover.test/l1' } } as LocalSong;
    const copy = { kind: 'ok', audioSrc: 'blob:copy-x1', blobUrl: 'blob:copy-x1' };
    /** Restores `song`; another song is asked for while the restore waits on `wait`. Answers what it wrote after that. */
    const overtakenDuring = async (song: SongResult, wait: string) => {
        const { refs, watch, setLyrics } = watchWithRefs({ address: true });
        const persistLastPlaybackCache = vi.fn(async () => undefined);
        makeSongCurrent(song);
        let asked = false;
        env.reached = reachedWait => {
            if (asked || !reachedWait.startsWith(wait)) return;
            asked = true;
            askForSong(otherSong);
            watch.take();
        };
        const restored = await restorePlaybackSourceForSong(song, { ...sourceParams(refs, setLyrics, [song]) as object, persistLastPlaybackCache } as never);
        expect(asked).toBe(true);
        return { restored, persistLastPlaybackCache, wrote: watch.take().filter(line => !line.startsWith('wait')) };
    };

    beforeEach(() => {
        vi.spyOn(URL, 'revokeObjectURL').mockImplementation(url => env.detail(`revoke ${url}`));
    });

    it.each([
        ['Navidrome', 'wait navidrome song', navidromeSong],
        ['Navidrome', 'navidrome lyrics', navidromeSong],
        ['a local file', 'library', localSong],
        ['a local file', 'local lyrics', localSong],
        ['a local file', 'cover cache', localSong],
        ['a local file', 'cover fetch', localSong],
        ['online', 'remembered cover', onlineSong],
        ['online', 'wait lyrics state', onlineSong],
        ['online', 'cached lyrics', onlineSong],
        ['online', 'wait lyrics x1', onlineSong],
    ] as const)('%s, another song asked for during "%s": nothing more is written, and the last-playback record is left alone', async (_kind, wait, song) => {
        env.songs = [coverMatchedOnline];
        // With lyrics or a cover in the cache the restore would write them right after that read.
        env.cachedLyrics = wait === 'cached lyrics' ? { lines: [{ fullText: 'la', startTime: 0, endTime: 1, words: [] }] } : null;
        env.cachedLocalCover = wait === 'cover cache' ? 'blob:cached-cover' : null;
        env.fetchedCover = wait === 'cover fetch' ? 'blob:fetched-cover' : null;
        env.rememberedCover = wait === 'remembered cover' ? 'blob:remembered-cover' : null;

        const { restored, persistLastPlaybackCache, wrote } = await overtakenDuring(structuredClone(song) as SongResult, wait);

        // 中途切歌不能再写入任何状态，但读取刚生成的封面地址必须归还。
        const lateCover = env.cachedLocalCover ?? env.fetchedCover ?? env.rememberedCover;
        expect(wrote).toEqual(lateCover ? [`revoke ${lateCover}`] : []);
        expect(restored).toBe('stale');
        expect(persistLastPlaybackCache).not.toHaveBeenCalled();
    });

    it.each([
        ['a local file, during the reading of the file', 'wait local file', localSong, ['revoke blob:l1']],
        ['a local file, during the reading of the catalog', 'catalog', localSong, ['revoke blob:l1']],
        ['online, during the fetch of a copy from the media cache', 'wait audio source', onlineSong, ['revoke blob:copy-x1']],
    ] as const)('%s: the blob URL it just made is given back, and nothing else is written', async (_what, wait, song, expected) => {
        env.audioResultFor.set('x1', copy);

        const { restored, wrote } = await overtakenDuring(song, wait);

        expect(wrote).toEqual(expected);
        expect(restored).toBe('stale');
    });

    it('a local file that cannot be read, another song asked for during the reading: the listener is not told about the old song', async () => {
        env.unreadable.add('l1');

        const { restored, wrote } = await overtakenDuring(localSong, 'wait local file');

        expect(wrote).toEqual([]);
        expect(restored).toBe('stale');
        expect(useStatusMessageStore.getState().message).toBeNull();
    });

    it('a local file found again under another id is restored to the end: the key it compares with follows the rebuilt song', async () => {
        const { refs, watch, setLyrics } = watchWithRefs();
        const remembered = { ...localSong, id: 'gone', name: 'L', localRef: { songId: 'gone' }, sourceRef: { kind: 'local', mediaId: 'gone' } } as unknown as SongResult;
        makeSongCurrent(remembered);
        watch.take();

        await expect(restorePlaybackSourceForSong(remembered, sourceParams(refs, setLyrics, [remembered]))).resolves.toBe('restored');

        expect(watch.take().slice(-2)).toEqual(['lyrics=null | song=L key=local:l1', 'cover=null key=local:l1']);
    });

    it.each([
        ['a local file, during the reading of the library', 'library', localSong, []],
        ['a local file, during the reading of the file', 'wait local file', localSong, ['revoke blob:l1']],
        ['a local file, during the reading of the catalog', 'catalog', localSong, ['revoke blob:l1']],
        ['Navidrome, during the server\'s answer', 'wait navidrome song', navidromeSong, []],
        ['online, during the reading of the lyrics state', 'wait lyrics state', onlineSong, []],
        ['online, during the fetch of a copy from the media cache', 'wait audio source', onlineSong, ['revoke blob:copy-x1']],
    ] as const)('%s, a play of the SAME song lands: the restore ends, and the play keeps its address and its blob URL', async (_what, wait, song, expected) => {
        env.audioResultFor.set('x1', copy);
        const { refs, watch, setLyrics } = watchWithRefs({ address: true });
        const persistLastPlaybackCache = vi.fn(async () => undefined);
        makeSongCurrent(song);
        const stillWanted = startRestore();
        let played = false;
        env.reached = reachedWait => {
            if (played || !reachedWait.startsWith(wait)) return;
            played = true;
            // What a play writes when its own wait ends: its blob URL, the ask, the address.
            refs.blobUrlRef.current = 'blob:of-the-play';
            askForSong(song);
            usePlaybackStore.getState().setAudioSrc('blob:of-the-play');
            watch.take();
        };

        const restored = await restorePlaybackSourceForSong(song, { ...sourceParams(refs, setLyrics, [song]) as object, persistLastPlaybackCache, stillWanted } as never);

        expect(played).toBe(true);
        expect(watch.take().filter(line => !line.startsWith('wait'))).toEqual(expected);
        expect(restored).toBe('stale');
        expect(usePlaybackStore.getState().audioSrc).toBe('blob:of-the-play');
        expect(refs.blobUrlRef.current).toBe('blob:of-the-play');
        expect(persistLastPlaybackCache).not.toHaveBeenCalled();
    });

    it('ends when the plays in flight are dropped, also while its song is still the one asked for', async () => {
        const { refs, watch, setLyrics } = watchWithRefs({ address: true });
        makeSongCurrent(onlineSong);
        const stillWanted = startRestore();
        // What opening the stage does before it asks for the stage's song.
        env.reached = reachedWait => { if (reachedWait.startsWith('wait audio source')) dropPlaysInFlight(); };
        watch.take();

        await expect(restorePlaybackSourceForSong(onlineSong, { ...sourceParams(refs, setLyrics, [onlineSong]) as object, stillWanted } as never)).resolves.toBe('stale');

        expect(watch.take().filter(line => line.startsWith('audio'))).toEqual([]);
    });
});

describe('a whole-queue write while the last session is read', () => {
    /**
     * Restores `song` and `queue` from the cache; a mod replaces the queue whole while `last_song` is read
     * (`replace`, or a bare count and store write of `modQueue`).
     */
    const restoreWithReplacement = async (song: SongResult, queue: SongResult[], modQueue: SongResult[], replace?: () => void) => {
        const { refs, setLyrics } = watchWithRefs();
        env.cache.set('last_song', song);
        env.cache.set('last_queue', queue);
        env.reached = wait => {
            if (wait !== 'cache last_song') return;
            if (replace) {
                replace();
                return;
            }
            noteWholeQueueWrite();
            replacePlayQueue(modQueue, false);
        };
        const persistLastPlaybackCache = vi.fn(async (_song: SongResult | null, _queue: SongResult[]) => undefined);
        useSessionRestoreController({
            blobUrlRef: refs.blobUrlRef,
            currentOnlineAudioUrlFetchedAtRef: refs.currentOnlineAudioUrlFetchedAtRef,
            setLyrics,
            restoreCachedThemeForSong: vi.fn(async () => 'none'),
            persistLastPlaybackCache,

            loadLocalSongs: vi.fn(async () => undefined),
            loadLocalPlaylists: vi.fn(async () => undefined),
            shouldAutoPlayRef: refs.shouldAutoPlay,
        } as never);
        vi.spyOn(console, 'log').mockImplementation(() => {});
        effectNaming('last_song')();
        await settle();
        return { refs, persistLastPlaybackCache };
    };

    it('keeps the mod\'s queue, restores the song, and saves and fetches around the mod\'s queue (online, with replay gain)', async () => {
        env.replayGain = { trackGain: -3 };
        const modQueue = [otherSong];
        const { refs, persistLastPlaybackCache } = await restoreWithReplacement(onlineSong, [onlineSong, otherSong], modQueue);

        expect(usePlaybackStore.getState().playQueue).toBe(modQueue);
        expect(refs.currentSongRef.current).toBe('online:bodian:x1');
        expect(usePlaybackStore.getState().audioSrc).toBe('https://audio.test/x1');
        // Saved with the song once it is current (the replacement's own save had no song to keep), and
        // again once the replay gain came: the mod's queue both times.
        expect(persistLastPlaybackCache.mock.calls.map(([, queue]) => queue)).toEqual([modQueue, modQueue]);
        expect(prefetchNearbySongs).toHaveBeenCalledWith(expect.objectContaining({ id: 'x1' }), modQueue, 'high', undefined);
    });

    it('saves the mod\'s queue on the local rebuild\'s path too', async () => {
        const modQueue = [otherSong];
        const { persistLastPlaybackCache } = await restoreWithReplacement(localSong, [localSong], modQueue);

        expect(usePlaybackStore.getState().playQueue).toBe(modQueue);
        expect(usePlaybackStore.getState().currentSong).toMatchObject({ name: 'L' });
        expect(persistLastPlaybackCache.mock.calls.length).toBeGreaterThan(0);
        expect(persistLastPlaybackCache.mock.calls.every(([, queue]) => queue === modQueue)).toBe(true);
    });


    it('counts a whole-queue write made once the App mounted, before the restore could start (on the desktop it waits for the window handoff check)', async () => {
        const { refs, setLyrics } = watchWithRefs();
        env.cache.set('last_song', onlineSong);
        env.cache.set('last_queue', [onlineSong, otherSong]);
        // Rendered with the App, which hands mods replaceQueue in the same commit.
        useSessionRestoreController({
            blobUrlRef: refs.blobUrlRef,
            currentOnlineAudioUrlFetchedAtRef: refs.currentOnlineAudioUrlFetchedAtRef,
            setLyrics,
            restoreCachedThemeForSong: vi.fn(async () => 'none'),
            persistLastPlaybackCache: vi.fn(async () => undefined),

            loadLocalSongs: vi.fn(async () => undefined),
            loadLocalPlaylists: vi.fn(async () => undefined),
            shouldAutoPlayRef: refs.shouldAutoPlay,
        } as never);
        vi.spyOn(console, 'log').mockImplementation(() => {});
        const restore = effectNaming('last_song');
        // A mod replaces the queue before the restore's effect gets to run.
        const modQueue = [otherSong];
        noteWholeQueueWrite();
        replacePlayQueue(modQueue, false);

        restore();
        await settle();

        expect(usePlaybackStore.getState().playQueue).toBe(modQueue);
        expect(refs.currentSongRef.current).toBe('online:bodian:x1');
    });

    it('without a whole-queue write restores the remembered queue as before', async () => {
        const { refs, setLyrics } = watchWithRefs();
        env.cache.set('last_song', onlineSong);
        env.cache.set('last_queue', [onlineSong, otherSong]);
        useSessionRestoreController({
            blobUrlRef: refs.blobUrlRef,
            currentOnlineAudioUrlFetchedAtRef: refs.currentOnlineAudioUrlFetchedAtRef,
            setLyrics,
            restoreCachedThemeForSong: vi.fn(async () => 'none'),
            persistLastPlaybackCache: vi.fn(async () => undefined),

            loadLocalSongs: vi.fn(async () => undefined),
            loadLocalPlaylists: vi.fn(async () => undefined),
            shouldAutoPlayRef: refs.shouldAutoPlay,
        } as never);
        vi.spyOn(console, 'log').mockImplementation(() => {});
        effectNaming('last_song')();
        await settle();

        expect(usePlaybackStore.getState().playQueue.map(song => song.id)).toEqual(['x1', 'y1']);
    });
});
