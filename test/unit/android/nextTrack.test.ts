import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NativeLoadRequest, NativePlaybackState } from '../../../src/android/nativeBridge';
import type { SongResult } from '../../../src/types';

// 执行真实预备逻辑、音频元素和缓存适配，仅替换 store 与原生／在线服务边界。
const fixture = vi.hoisted(() => {
    const store = <T extends object>(initial: T) => {
        let state = initial;
        const listeners = new Set<(state: T, previous: T) => void>();
        return {
            getState: () => state,
            subscribe: (listener: (state: T, previous: T) => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
            setState: (patch: Partial<T>) => {
                const previous = state;
                state = { ...state, ...patch };
                for (const listener of listeners) listener(state, previous);
            },
        };
    };
    return {
        playback: store({ currentSong: null as SongResult | null, audioSrc: null as string | null, playQueue: [] as SongResult[], isFmMode: false }),
        audio: store({ loopMode: 'off' as 'off' | 'one' | 'all', audioQuality: 'high', enableMediaCache: true }),
        next: null as { source: string; requestId: string } | null,
        active: {} as NativePlaybackState,
        listener: (_state: NativePlaybackState) => {},
        cached: new Map<string, string>(),
        source: async (song: SongResult, _quality: string): Promise<{ url: string } | null> => ({ url: `https://music.example/${song.id}.mp3` }),
    };
});

vi.mock('../../../src/stores/usePlaybackStore', () => ({ usePlaybackStore: fixture.playback }));
vi.mock('../../../src/stores/useAudioSettingsStore', () => ({ useAudioSettingsStore: fixture.audio }));
vi.mock('../../../src/services/onlineMusic/omni', () => ({ omni: {
    getAudioSource: (song: SongResult, quality: string) => fixture.source(song, quality),
    resolveAudioQuality: (_provider: string, quality: string) => quality,
    levelOfAudioSource: () => null,
    isPreviewAudioSource: () => false,
} }));
vi.mock('../../../src/services/onlineMusic/songMetadata', () => ({
    getSongArtistLabel: () => '歌手', getSongAlbumLabel: () => '专辑', getSongCoverUrl: () => '',
}));
vi.mock('../../../src/services/db', () => ({ getLocalSong: async () => null }));
vi.mock('../../../src/services/navidromeService', () => ({ getNavidromeConfig: () => null, navidromeApi: {} }));
vi.mock('../../../src/android/nativeBridge', () => ({
    isAndroidCar: () => true,
    FoliaCar: {
        getState: async () => fixture.active,
        load: async (request: NativeLoadRequest) => {
            fixture.active = { ...request, duration: 120, buffered: 0, playing: request.playWhenReady, ended: false };
            return fixture.active;
        },
        setNext: async (request: { source: string; requestId: string }) => { fixture.next = request.source ? request : null; },
        getCachedSource: async ({ cacheKey }: { cacheKey: string }) => ({ source: fixture.cached.get(cacheKey) ?? null, complete: fixture.cached.has(cacheKey) }),
        addListener: async (_event: string, listener: typeof fixture.listener) => {
            fixture.listener = listener;
            return { remove: async () => { fixture.listener = () => {}; } };
        },
        play: async () => undefined,
        pause: async () => undefined,
        setVolume: async () => undefined,
    },
}));

import { bindAndroidAudioDeck, installAndroidNextTrack } from '../../../src/android/playbackBridge';

class AudioHost extends EventTarget {
    attributes = new Map<string, string>();
    getAttribute(name: string) { return this.attributes.get(name) ?? null; }
    setAttribute(name: string, value: string) { this.attributes.set(name, value); }
    removeAttribute(name: string) { this.attributes.delete(name); }
}

const songs = ['A', 'B', 'C'].map(id => ({ id, name: id, artists: [], album: { id: 'album', name: '专辑' }, durationMs: 120000 } as SongResult));
const [a, b, c] = songs;
const deferred = <T,>() => {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((accept, fail) => { resolve = accept; reject = fail; });
    return { promise, resolve, reject };
};
const settle = () => new Promise<void>(resolve => setTimeout(resolve, 0));
let dispose: () => void;

const setup = async () => {
    fixture.playback.setState({ currentSong: a, audioSrc: 'https://music.example/A.mp3', playQueue: [a, b] });
    dispose = installAndroidNextTrack();
    const host = new AudioHost() as unknown as HTMLAudioElement;
    bindAndroidAudioDeck(host, 'next-track-test');
    host.src = 'https://music.example/A.mp3';
    await settle();
    return host;
};

beforeEach(() => {
    fixture.playback.setState({ currentSong: null, audioSrc: null, playQueue: [], isFmMode: false });
    fixture.audio.setState({ loopMode: 'off', audioQuality: 'high' });
    fixture.next = null;
    fixture.active = {} as NativePlaybackState;
    fixture.cached.clear();
    fixture.source = async song => ({ url: `https://music.example/${song.id}.mp3` });
    dispose = () => {};
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
    dispose();
    bindAndroidAudioDeck(null, 'next-track-test');
    vi.restoreAllMocks();
});

describe('Android 下一首原生预备槽位', () => {
    it.each(['null', 'reject'] as const)('删除 B 后 C 地址返回 %s，原生不得继续播放 B，并交回 ended', async result => {
        const host = await setup();
        expect(fixture.next?.source).toBe('https://music.example/B.mp3');
        fixture.source = async () => { if (result === 'reject') throw new Error('C 不可用'); return null; };
        fixture.playback.setState({ playQueue: [a, c] });
        await settle();
        expect(fixture.next).toBeNull();
        let ended = 0;
        host.addEventListener('ended', () => { ended++; });
        fixture.listener({ ...fixture.active, playing: false, ended: true, position: 120 });
        expect(ended).toBe(1);
    });

    it('新地址尚未返回时已经废弃旧预备曲', async () => {
        await setup();
        const gate = deferred<{ url: string } | null>();
        fixture.source = () => gate.promise;
        fixture.playback.setState({ playQueue: [a, c] });
        expect(fixture.next).toBeNull();
        gate.resolve({ url: 'https://music.example/C.mp3' });
        await settle();
        expect(fixture.next?.source).toBe('https://music.example/C.mp3');
    });

    it.each(['empty', 'one'] as const)('%s 队列／循环模式清除旧预备曲', async mode => {
        await setup();
        if (mode === 'empty') fixture.playback.setState({ playQueue: [] });
        else fixture.audio.setState({ loopMode: 'one' });
        await settle();
        expect(fixture.next).toBeNull();
    });

    it.each(['currentSong', 'audioSrc'] as const)('清除 %s 时即使不能继续预备也须清除旧槽位', async field => {
        await setup();
        fixture.playback.setState({ [field]: null });
        await settle();
        expect(fixture.next).toBeNull();
    });

    it('修改音质时先清空旧音质，解析失败不恢复旧地址', async () => {
        await setup();
        fixture.source = async () => null;
        fixture.audio.setState({ audioQuality: 'lossless' });
        await settle();
        expect(fixture.next).toBeNull();
    });

    it('快速 B → C 后迟到的 B 地址不能覆盖 C', async () => {
        const gate = deferred<{ url: string } | null>();
        fixture.source = async song => song.id === 'B' ? gate.promise : { url: 'https://music.example/C.mp3' };
        await setup();
        fixture.playback.setState({ playQueue: [a, c] });
        await settle();
        expect(fixture.next?.source).toBe('https://music.example/C.mp3');
        gate.resolve({ url: 'https://music.example/B.mp3' });
        await settle();
        expect(fixture.next?.source).toBe('https://music.example/C.mp3');
    });

    it('dispose 后迟到的地址不能重新填入槽位', async () => {
        const gate = deferred<{ url: string } | null>();
        fixture.source = () => gate.promise;
        await setup();
        dispose();
        gate.resolve({ url: 'https://music.example/B.mp3' });
        await settle();
        expect(fixture.next).toBeNull();
    });

    it('原生 loaded 回调刷新预备，并优先使用完整缓存', async () => {
        fixture.cached.set('audio_online:netease:B:high', 'file:///cached-B.mp3');
        fixture.source = async () => { throw new Error('断网'); };
        const host = await setup();
        expect(host.readyState).toBeGreaterThanOrEqual(1);
        expect(fixture.next?.source).toBe('file:///cached-B.mp3');
    });
});
