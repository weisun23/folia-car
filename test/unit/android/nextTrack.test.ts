import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NativeLoadRequest, NativePlaybackState } from '../../../src/android/nativeBridge';
import type { SongResult } from '../../../src/types';
import type { AccountReadOutcome } from '../../../src/services/onlineMusic/account/accountRead';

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
        accountOutcome: 'read' as AccountReadOutcome,
        previewSource: null as string | null,
        navidromeSource: null as string | null,
        source: async (song: SongResult, _quality: string): Promise<{ url: string } | null> => ({ url: `https://music.example/${song.id}.mp3` }),
    };
});

vi.mock('../../../src/stores/usePlaybackStore', () => ({ usePlaybackStore: fixture.playback }));
vi.mock('../../../src/stores/useAudioSettingsStore', () => ({ useAudioSettingsStore: fixture.audio }));
vi.mock('../../../src/services/onlineMusic/omni', () => ({ omni: {
    getAudioSource: (song: SongResult, quality: string) => fixture.source(song, quality),
    resolveAudioQuality: (_provider: string, quality: string) => quality,
    levelOfAudioSource: (source: string) => source === fixture.previewSource ? 'standard' : null,
    isPreviewAudioSource: (source: string) => source === fixture.previewSource,
    readAccount: async () => fixture.accountOutcome,
} }));
// 保留真实登录确认端口到 Native 的接线，只隔离此前已由汽水集成测试覆盖的 Web 预取存储。
vi.mock('../../../src/services/prefetchService', () => ({ clearPrefetchRuntime: () => {} }));
vi.mock('../../../src/services/onlineMusic/songMetadata', () => ({
    getSongArtistLabel: () => '歌手', getSongAlbumLabel: () => '专辑', getSongCoverUrl: () => '',
}));
vi.mock('../../../src/services/db', () => ({ getLocalSong: async () => null }));
vi.mock('../../../src/services/navidromeService', () => ({ getNavidromeConfig: () => fixture.navidromeSource ? {} : null, navidromeApi: { getStreamUrl: () => fixture.navidromeSource } }));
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
import { nativeSongCacheKey, rememberNativePlayback, takeNativePlaybackSource } from '../../../src/android/cache';
import { readProviderAccount } from '../../../src/library/core/account/providerAccountDeps.service';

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
    fixture.accountOutcome = 'read';
    fixture.previewSource = null;
    fixture.navidromeSource = null;
    rememberNativePlayback(null);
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
    it('在线预备曲与主播放使用同一正规化规则，避免酷狗 HTTP 来源绕过 HTTPS', async () => {
        const source = 'http://fs.youthandroid2.kugou.com/fixture.mp3?key=fixture%2Bsignature%3D&empty=';
        // omni 按正规化后的地址登记元数据，预备曲使用相同身份继续识别试听与音质。
        fixture.previewSource = source.replace('http:', 'https:');
        fixture.source = async () => ({ url: source });
        await setup();
        expect(fixture.next).toMatchObject({ source: fixture.previewSource, context: { cacheEnabled: false, cacheKey: nativeSongCacheKey(b, 'standard') } });
    });

    it('私人 Navidrome 下一首沿用用户 HTTP 地址，不走公共在线来源正规化', async () => {
        const source = 'http://192.168.1.2:4533/rest/stream?id=fixture&label=music.126.net';
        fixture.navidromeSource = source;
        await setup();
        const next = { ...b, isNavidrome: true, navidromeData: { id: 'fixture' } } as SongResult;
        fixture.playback.setState({ playQueue: [a, next] });
        await settle();
        expect(fixture.next?.source).toBe(source);
    });

    it('当前试听以 HTTPS 交给 Native，JS 来源与试听缓存判定保留原地址', async () => {
        const host = await setup();
        const source = 'http://sjy6.stream.qqmusic.qq.com/RS02fixture.mp3?vkey=fixture%2Bsignature%3D';
        fixture.previewSource = source;
        fixture.playback.setState({ audioSrc: source });
        host.src = source;
        await settle();
        expect(fixture.active.source).toBe(source.replace('http:', 'https:'));
        expect(host.currentSrc).toBe(source);
        expect(fixture.active.context).toMatchObject({ cacheEnabled: false, cacheKey: nativeSongCacheKey(a, 'standard') });
    });

    it('预备试听也使用 HTTPS，并按原始来源保留试听与音质映射', async () => {
        const source = 'http://sjy6.stream.qqmusic.qq.com/RS02fixture.mp3?vkey=fixture%2Bsignature%3D';
        fixture.previewSource = source;
        fixture.source = async () => ({ url: source });
        await setup();
        expect(fixture.next).toMatchObject({ source: source.replace('http:', 'https:'), context: { cacheEnabled: false, cacheKey: nativeSongCacheKey(b, 'standard') } });
        rememberNativePlayback({ ...fixture.active, ...fixture.next });
        expect(takeNativePlaybackSource(b, 'standard')).toBe(source);
    });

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

    it('私人 FM 单曲循环时不请求下一首，关闭循环后恢复预备', async () => {
        fixture.playback.setState({ isFmMode: true });
        fixture.audio.setState({ loopMode: 'one' });
        const source = vi.fn(fixture.source);
        fixture.source = source;
        await setup();
        expect(source).not.toHaveBeenCalled();
        expect(fixture.next).toBeNull();

        fixture.audio.setState({ loopMode: 'off' });
        await settle();
        expect(fixture.next?.source).toBe('https://music.example/B.mp3');
        fixture.audio.setState({ loopMode: 'one' });
        await settle();
        expect(fixture.next).toBeNull();
    });

    it('队尾进入私人 FM 清除绕回队首的预备曲，退出后沿用列表循环', async () => {
        fixture.audio.setState({ loopMode: 'all' });
        await setup();
        fixture.playback.setState({ playQueue: [b, a] });
        await settle();
        expect(fixture.next?.source).toBe('https://music.example/B.mp3');

        fixture.playback.setState({ isFmMode: true });
        await settle();
        expect(fixture.next).toBeNull();
        expect(fixture.audio.getState().loopMode).toBe('all');

        fixture.playback.setState({ isFmMode: false });
        await settle();
        expect(fixture.next?.source).toBe('https://music.example/B.mp3');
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

    it.each(['read', 'not read'] as const)('成功登录清除旧试听预备并重新解析，不打断当前播放（%s）', async outcome => {
        await setup();
        fixture.accountOutcome = outcome;
        const current = fixture.active;
        const gate = deferred<{ url: string } | null>();
        fixture.source = () => gate.promise;
        await expect(readProviderAccount('netease', 'sign-in')).resolves.toBe(true);
        expect(fixture.next).toBeNull();
        expect(fixture.active).toBe(current);
        expect(fixture.playback.getState().audioSrc).toBe('https://music.example/A.mp3');
        gate.resolve({ url: 'https://music.example/account-B.mp3' });
        await settle();
        expect(fixture.next?.source).toBe('https://music.example/account-B.mp3');
    });

    it('成功登录前启动的旧试听解析迟到时不能覆盖新账号的下一首', async () => {
        const guest = deferred<{ url: string } | null>();
        fixture.source = () => guest.promise;
        await setup();
        fixture.source = async () => ({ url: 'https://music.example/account-B.mp3' });
        await readProviderAccount('netease', 'sign-in');
        await settle();
        guest.resolve({ url: 'https://music.example/guest-preview-B.mp3' });
        await settle();
        expect(fixture.next?.source).toBe('https://music.example/account-B.mp3');
    });

    it('成功登录清除尚未消费的旧账号 Native 恢复来源', async () => {
        await setup();
        rememberNativePlayback({ ...fixture.active, source: 'https://music.example/guest-preview-B.mp3',
            context: { cacheKey: nativeSongCacheKey(b, 'high') } });
        await readProviderAccount('netease', 'sign-in');
        expect(takeNativePlaybackSource(b, 'high')).toBeNull();
    });

    it.each(['unknown', 'nobody', 'ran out', 'switch'] as const)('登录未成功或普通切换不改变原生预备和接管来源（%s）', async outcome => {
        await setup();
        const next = fixture.next;
        fixture.accountOutcome = outcome === 'switch' ? 'read' : outcome;
        rememberNativePlayback({ ...fixture.active, source: 'https://music.example/guest-preview-B.mp3',
            context: { cacheKey: nativeSongCacheKey(b, 'high') } });
        await readProviderAccount('netease', outcome === 'switch' ? 'switch' : 'sign-in');
        await settle();
        expect(fixture.next).toBe(next);
        expect(takeNativePlaybackSource(b, 'high')).toBe('https://music.example/guest-preview-B.mp3');
    });
});
