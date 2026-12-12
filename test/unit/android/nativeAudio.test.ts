import { describe, expect, it } from 'vitest';
import { attachNativeAudio, bypassNativeAudioCacheAfterFailure, prepareNativeRecoveryPosition } from '../../../src/android/nativeAudio';
import type { FoliaCarPlugin, NativePlaybackState } from '../../../src/android/nativeBridge';

// 用真实事件和状态检查 Web 音频契约，原生边界以可控服务代替。
class AudioHost extends EventTarget {
    attributes = new Map<string, string>();
    currentTime = 0;
    duration = 0;
    paused = true;
    ended = false;
    error = null;
    readyState = 0;
    buffered = { length: 0, start: () => 0, end: () => 0 };
    pause() {}
    getAttribute(name: string) { return this.attributes.get(name) ?? null; }
    setAttribute(name: string, value: string) { this.attributes.set(name, value); }
    removeAttribute(name: string) { this.attributes.delete(name); }
}

const deferred = <T,>() => {
    let resolve!: (value: T) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((accept, fail) => { resolve = accept; reject = fail; });
    return { promise, resolve, reject };
};

const settle = () => new Promise<void>(resolve => setTimeout(resolve, 0));

const setup = (loadGate?: Promise<void>, overrides: Partial<FoliaCarPlugin> = {}, resolveSource?: (source: string) => Promise<string>, clock?: () => number, getContext?: () => Record<string, unknown>) => {
    const host = new AudioHost() as unknown as HTMLAudioElement;
    const loads: Array<{ source: string; requestId: string }> = [];
    const actions: string[] = [];
    let listener: (state: NativePlaybackState) => void = () => undefined;
    const bridge = {
        load: async (request: { source: string; requestId: string }) => { loads.push(request); await loadGate; return {} as NativePlaybackState; },
        play: async () => { actions.push('play'); },
        pause: async () => { actions.push('pause'); },
        seek: async () => undefined,
        setVolume: async () => undefined,
        setLoop: async () => undefined,
        addListener: async (_event: string, callback: typeof listener) => { listener = callback; return { remove: async () => { actions.push('remove'); } }; },
        getState: async () => ({} as NativePlaybackState),
        ...overrides,
    } as unknown as FoliaCarPlugin;
    const dispose = attachNativeAudio(host, 'A', bridge, { resolveSource, clock, getContext });
    const update = (requestId: string, extra: Partial<NativePlaybackState> = {}) => listener({ deckId: 'A', requestId, source: host.src, position: 12, duration: 120, buffered: 20, playing: false, ended: false, ...extra });
    return { host, loads, actions, update, dispose };
};

describe('Android 原生音频与官方音频元素契约', () => {
    it.each([false, true])('换签后的首次 load 仅为匹配地址使用一次断点，中途切歌 %s', async switched => {
        const positions: number[] = [];
        const { host, dispose } = setup(undefined, {
            load: async request => { positions.push(request.position); return {} as NativePlaybackState; },
        });
        try {
            const refreshed = 'https://music.example/current.mp3?signature=renewed';
            prepareNativeRecoveryPosition(host, refreshed, 95);
            host.src = switched ? 'https://music.example/other.mp3' : refreshed;
            await host.play();
            host.src = 'https://music.example/next.mp3';
            await host.play();
            host.src = refreshed;
            await host.play();
            expect(positions).toEqual([switched ? 0 : 95, 0, 0]);
        } finally { await dispose(); }
    });

    it('手动Retry只为已确认的同音质坏缓存重新武装一次禁读', async () => {
        const contexts: Array<Record<string, unknown> | undefined> = [];
        const { host, loads, update, dispose } = setup(undefined, {
            load: async request => { contexts.push(request.context); loads.push(request); return {} as NativePlaybackState; },
        }, undefined, undefined, () => ({ cacheKey: 'fixture:high' }));
        try {
            host.src = 'https://music.example/one.mp3';
            await host.play();
            update(loads[0].requestId, { error: 'ERROR_CODE_DECODING_FAILED: synthetic' });
            expect(bypassNativeAudioCacheAfterFailure(host)).toBe(true);
            host.load();
            await settle();
            update(loads[1].requestId, { error: 'ERROR_CODE_IO_NETWORK_CONNECTION_FAILED: synthetic' });
            expect(bypassNativeAudioCacheAfterFailure(host)).toBe(false);
            expect(bypassNativeAudioCacheAfterFailure(host, true)).toBe(true);
            host.load();
            await settle();
            expect(contexts.slice(1)).toEqual([
                { cacheKey: 'fixture:high', cacheReadEnabled: false }, { cacheKey: 'fixture:high', cacheReadEnabled: false },
            ]);
            update(loads[2].requestId, { error: 'ERROR_CODE_IO_NETWORK_CONNECTION_FAILED: synthetic' });
            host.load();
            await settle();
            expect(contexts[3]).toEqual({ cacheKey: 'fixture:high' });
        } finally { await dispose(); }
    });

    it.each(['ERROR_CODE_IO_NETWORK_CONNECTION_FAILED', 'ERROR_CODE_IO_BAD_HTTP_STATUS', 'ERROR_CODE_FAILED_RUNTIME_CHECK'])(
        '网络或运行时错误不把原生缓存判坏：%s', async code => {
        const { host, loads, update, dispose } = setup(undefined, {}, undefined, undefined, () => ({ cacheKey: 'fixture:high' }));
        try {
            host.src = 'https://music.example/one.mp3';
            await host.play();
            update(loads[0].requestId, { error: `${code}: synthetic` });
            expect(bypassNativeAudioCacheAfterFailure(host)).toBe(false);
        } finally { await dispose(); }
    });

    it('等待恢复时切歌或改音质不能把旧缓存禁读传给新身份', async () => {
        let cacheKey = 'fixture:high';
        const requests: Array<Record<string, unknown> | undefined> = [];
        const { host, loads, update, dispose } = setup(undefined, {
            load: async request => { requests.push(request.context); loads.push(request); return {} as NativePlaybackState; },
        }, undefined, undefined, () => ({ cacheKey }));
        try {
            host.src = 'https://music.example/one.mp3';
            await host.play();
            update(loads[0].requestId, { error: 'ERROR_CODE_DECODING_FAILED: synthetic' });
            expect(bypassNativeAudioCacheAfterFailure(host)).toBe(true);
            cacheKey = 'other:standard';
            host.src = 'https://music.example/other.mp3';
            await host.play();
            expect(requests[1]).toEqual({ cacheKey: 'other:standard' });
            expect(bypassNativeAudioCacheAfterFailure(host, true)).toBe(false);
        } finally { await dispose(); }
    });

    it('显式load只在当前请求出错后重载同源并保留95秒位置', async () => {
        const { host, loads, update } = setup();
        host.src = 'https://music.example/one.mp3';
        await host.play();
        update(loads[0].requestId, { position: 95 });
        host.load();
        await settle();
        expect(loads).toHaveLength(1);
        update(loads[0].requestId, { position: 95, error: 'ERROR_CODE_IO_NETWORK_CONNECTION_FAILED: 音频读取失败' });
        host.load();
        host.load();
        await settle();
        expect(loads).toHaveLength(2);
        expect(loads[1].requestId).not.toBe(loads[0].requestId);
        expect(host.currentTime).toBe(95);
        expect(host.error).toBeNull();
    });

    it('持续错误状态只通知一次，清除、错误变化和重新加载后允许再通知', async () => {
        const { host, loads, update } = setup();
        host.src = 'https://music.example/one.mp3';
        await host.play();
        let errors = 0;
        host.addEventListener('error', () => { errors++; });
        const error = 'ERROR_CODE_IO_NETWORK_CONNECTION_FAILED: 音频读取失败';
        update(loads[0].requestId, { stateSequence: 1, position: 95, error });
        update(loads[0].requestId, { stateSequence: 2, position: 95, error });
        expect(errors).toBe(1);
        expect(host.currentTime).toBe(95);
        update(loads[0].requestId, { stateSequence: 3, error: null });
        update(loads[0].requestId, { stateSequence: 4, error });
        expect(errors).toBe(2);
        update(loads[0].requestId, { stateSequence: 5, error: 'ERROR_CODE_DECODING_FAILED: 解码失败' });
        expect(errors).toBe(3);
        host.src = 'https://music.example/two.mp3';
        await host.play();
        update(loads.at(-1)!.requestId, { stateSequence: 6, error });
        expect(errors).toBe(4);
    });

    it.each([
        ['ERROR_CODE_IO_NETWORK_CONNECTION_FAILED: 音频读取失败', 2],
        ['ERROR_CODE_DECODING_FAILED: 音频读取失败', 3],
        ['ERROR_CODE_PARSING_CONTAINER_MALFORMED: 音频读取失败', 3],
        ['ERROR_CODE_DECODING_FORMAT_UNSUPPORTED: 音频读取失败', 4],
        [{ code: 'ERROR_CODE_IO_INVALID_HTTP_CONTENT_TYPE', message: '音频读取失败' }, 4],
    ] as const)('原生错误保留网络、解码或格式分类 %j', async (error, expectedCode) => {
        const { host, loads, update } = setup();
        host.src = 'https://music.example/one.mp3';
        await host.play();
        update(loads[0].requestId, { error });
        expect(host.error?.code).toBe(expectedCode);
        expect(host.paused).toBe(true);
    });

    it.each([
        ['folia-youtube://watch/dQw4w9WgXcQ', 'youtube-official', 12],
        ['https://music.example/one.mp3', 'media3', 17],
    ] as const)('%s只按该backend的真实时钟规则读取进度', async (source, backend, expected) => {
        let now = 0;
        const { host, loads, update } = setup(undefined, {}, undefined, () => now);
        host.src = source;
        await settle();
        update(loads[0].requestId, { position: 12, playing: true, playWhenReady: true, backend });
        now = 5000;
        expect(host.currentTime).toBe(expected);
    });

    it('官方视频缺少原生状态返回时必须拒绝，不能走旧桥的乐观playing分支', async () => {
        const { host } = setup();
        let playing = 0;
        host.addEventListener('playing', () => { playing++; });
        host.src = 'folia-youtube://watch/dQw4w9WgXcQ';
        await expect(host.play()).rejects.toThrow('native player did not provide playback state');
        expect(playing).toBe(0);
        expect(host.paused).toBe(true);
    });

    it('官方视频打开界面或缓冲均不等于开始播放', async () => {
        const controls = setup(undefined, { play: async () => ({ deckId: 'A', requestId: controls.loads[0].requestId,
            source: controls.host.src, position: 0, duration: 0, buffered: 0, playing: false, playWhenReady: true,
            buffering: true, ended: false, backend: 'youtube-official' }) });
        let playing = 0;
        controls.host.addEventListener('playing', () => { playing++; });
        controls.host.src = 'folia-youtube://watch/dQw4w9WgXcQ';
        await controls.host.play();
        expect(playing).toBe(0);
        controls.update(controls.loads[0].requestId, { playing: true, playWhenReady: true, backend: 'youtube-official' });
        expect(playing).toBe(1);
    });

    it.each(['resolve', 'load'] as const)('切歌后旧曲 %s 异步失败不能暂停新曲或触发错误恢复', async (stage) => {
        const gate = deferred<string>();
        const overrides = stage === 'load' ? { load: async (request: { source: string }) => {
            if (request.source.includes('one')) await gate.promise;
            return {} as NativePlaybackState;
        } } : {};
        const { host } = setup(undefined, overrides, async source => stage === 'resolve' && source.includes('one') ? gate.promise : source);
        let errors = 0;
        host.addEventListener('error', () => { errors++; });
        host.src = 'https://music.example/one.mp3';
        await settle();
        host.src = 'https://music.example/two.mp3';
        await host.play();
        gate.reject(new Error('old blob failed'));
        await settle();
        expect(host.paused).toBe(false);
        expect(host.error).toBeNull();
        expect(errors).toBe(0);
    });

    it.each(['seek', 'setVolume', 'setLoop', 'pause'] as const)('切歌后旧曲 %s 拒绝不能污染新曲', async (operation) => {
        const gate = deferred<unknown>();
        let delayed = false;
        const { host } = setup(undefined, { [operation]: async () => delayed ? gate.promise : undefined });
        let errors = 0;
        host.addEventListener('error', () => { errors++; });
        host.src = 'https://music.example/one.mp3';
        await host.play();
        delayed = true;
        if (operation === 'seek') host.currentTime = 25;
        if (operation === 'setVolume') host.volume = 0.5;
        if (operation === 'setLoop') host.loop = true;
        if (operation === 'pause') host.pause();
        delayed = false;
        host.src = 'https://music.example/two.mp3';
        await host.play();
        gate.reject(new Error('old command failed'));
        await settle();
        expect(host.paused).toBe(false);
        expect(host.error).toBeNull();
        expect(errors).toBe(0);
    });

    it.each(['resolve', 'setVolume', 'play'] as const)('公开 play 的旧 %s 拒绝以 AbortError 通知官方调用方', async (stage) => {
        const gate = deferred<unknown>();
        let delayed = true;
        const command = async () => delayed ? gate.promise : undefined;
        const overrides = stage === 'resolve' ? {} : { [stage]: command };
        const { host } = setup(undefined, overrides, async source => stage === 'resolve' && source.includes('one') ? String(await gate.promise) : source);
        let errors = 0;
        host.addEventListener('error', () => { errors++; });
        host.src = 'https://music.example/one.mp3';
        const oldPlay = host.play();
        const oldResult = oldPlay.catch(error => error);
        await settle();
        delayed = false;
        host.src = 'https://music.example/two.mp3';
        await host.play();
        gate.reject(new Error('old play failed'));
        expect(await oldResult).toMatchObject({ name: 'AbortError' });
        await settle();
        expect(host.paused).toBe(false);
        expect(host.error).toBeNull();
        expect(errors).toBe(0);
    });

    it('旧 pause 成功结果不能覆盖同曲后发出的播放意图', async () => {
        const gate = deferred<NativePlaybackState>();
        const { host, loads } = setup(undefined, { pause: async () => gate.promise });
        host.src = 'https://music.example/one.mp3';
        await host.play();
        host.pause();
        await host.play();
        gate.resolve({ deckId: 'A', requestId: loads[0].requestId, source: host.src, position: 0, duration: 120, buffered: 0, playing: false, playWhenReady: false, ended: false });
        await settle();
        expect(host.paused).toBe(false);
        expect(host.error).toBeNull();
    });

    it('旧 seek 完成不能在新曲上派发进度事件', async () => {
        const gate = deferred<unknown>();
        const { host } = setup(undefined, { seek: async () => gate.promise });
        host.src = 'https://music.example/one.mp3';
        await host.play();
        host.currentTime = 25;
        host.src = 'https://music.example/two.mp3';
        await host.play();
        let progressEvents = 0;
        host.addEventListener('seeked', () => { progressEvents++; });
        host.addEventListener('timeupdate', () => { progressEvents++; });
        gate.resolve(undefined);
        await settle();
        expect(progressEvents).toBe(0);
        expect(host.currentTime).toBeLessThan(1);
        expect(host.paused).toBe(false);
    });

    it('同曲已被新的音量设置替代的失败不能暂停播放', async () => {
        const gate = deferred<unknown>();
        let delayed = false;
        const { host } = setup(undefined, { setVolume: async () => delayed ? gate.promise : undefined });
        host.src = 'https://music.example/one.mp3';
        await host.play();
        delayed = true;
        host.volume = 0.5;
        delayed = false;
        host.muted = true;
        gate.reject(new Error('superseded volume failed'));
        await settle();
        expect(host.paused).toBe(false);
        expect(host.error).toBeNull();
    });

    it.each(['resolve', 'load', 'play'] as const)('当前 %s 失败保留真实错误并通知官方恢复', async (stage) => {
        const gate = deferred<never>();
        const overrides = stage === 'resolve' ? {} : { [stage]: async () => gate.promise };
        const { host } = setup(undefined, overrides, stage === 'resolve' ? () => gate.promise : undefined);
        let errors = 0;
        host.addEventListener('error', () => { errors++; });
        host.src = 'https://music.example/one.mp3';
        const result = host.play().catch(error => error);
        await settle();
        gate.reject(new Error('current playback failed'));
        expect(await result).toMatchObject({ message: 'current playback failed' });
        await settle();
        expect(host.paused).toBe(true);
        expect(host.error?.message).toBe('current playback failed');
        expect(errors).toBe(1);
    });

    it('当前异步命令失败仍触发官方错误恢复', async () => {
        const gate = deferred<unknown>();
        const { host } = setup(undefined, { seek: async () => gate.promise });
        let errors = 0;
        host.addEventListener('error', () => { errors++; });
        host.src = 'https://music.example/one.mp3';
        await host.play();
        host.currentTime = 20;
        gate.reject(new Error('current seek failed'));
        await settle();
        expect(host.paused).toBe(true);
        expect(host.error?.message).toBe('current seek failed');
        expect(errors).toBe(1);
    });

    it('销毁后旧失败不能写入音频错误状态', async () => {
        const gate = deferred<string>();
        const { host, dispose } = setup(undefined, {}, () => gate.promise);
        let errors = 0;
        host.addEventListener('error', () => { errors++; });
        host.src = 'https://music.example/one.mp3';
        await settle();
        await dispose();
        gate.reject(new Error('disposed failure'));
        await settle();
        expect(host.error).toBeNull();
        expect(errors).toBe(0);
    });

    it('加载中主动暂停不能被迟到的播放请求重新启动', async () => {
        let release!: () => void;
        const { host, actions } = setup(new Promise<void>(resolve => { release = resolve; }));
        host.src = 'https://music.example/one.mp3';
        const pendingPlay = host.play();
        host.pause();
        release();
        await expect(pendingPlay).rejects.toMatchObject({ name: 'AbortError' });
        expect(actions).not.toContain('play');
        expect(host.paused).toBe(true);
    });

    it('缓冲期间保持播放意图但不让歌词时间继续漂移', async () => {
        const { host, loads, update } = setup();
        host.src = 'https://music.example/one.mp3';
        await host.play();
        update(loads[0].requestId, { playing: false, playWhenReady: true, buffering: true });
        expect(host.paused).toBe(false);
        expect(host.currentTime).toBe(12);
    });

    it('同曲迟到的状态也不能回退最新暂停状态', async () => {
        const { host, loads, update } = setup();
        host.src = 'https://music.example/one.mp3';
        await host.play();
        update(loads[0].requestId, { position: 30, playing: false, stateSequence: 12 });
        update(loads[0].requestId, { position: 29, playing: true, stateSequence: 11 });
        expect(host.currentTime).toBe(30);
        expect(host.paused).toBe(true);
    });
    it('原生进度和时长能够被官方歌词时钟与进度条读取', async () => {
        const { host, loads, update } = setup();
        host.src = 'https://music.example/one.mp3';
        await host.play();
        update(loads[0].requestId);
        expect(host.currentTime).toBe(12);
        expect(host.duration).toBe(120);
        expect(host.readyState).toBeGreaterThanOrEqual(1);
        expect(host.buffered.end(0)).toBe(20);
    });

    it('快速切歌后旧曲结束和旧错误不会结束新曲', async () => {
        const { host, loads, update } = setup();
        host.src = 'https://music.example/one.mp3';
        await host.play();
        const oldRequest = loads[0].requestId;
        host.src = 'https://music.example/two.mp3';
        await host.play();
        update(loads.at(-1)!.requestId, { position: 3 });
        update(oldRequest, { position: 120, ended: true, error: 'old failure' });
        expect(host.currentTime).toBe(3);
        expect(host.ended).toBe(false);
        expect(host.error).toBeNull();
    });

    it('用户主动暂停立即反映到音频契约并通知原生服务', async () => {
        const { host, loads, update, actions } = setup();
        host.src = 'https://music.example/one.mp3';
        await host.play();
        update(loads[0].requestId, { playing: true });
        host.pause();
        expect(host.paused).toBe(true);
        await Promise.resolve();
        expect(actions).toContain('pause');
    });

    it('原生结束事件只通知一次，避免队列连续跳过歌曲', async () => {
        const { host, loads, update } = setup();
        host.src = 'https://music.example/one.mp3';
        await host.play();
        let ended = 0;
        host.addEventListener('ended', () => { ended++; });
        update(loads[0].requestId, { ended: true });
        update(loads[0].requestId, { ended: true });
        expect(ended).toBe(1);
    });

    it('界面销毁仅解除订阅，不停止原生正在播放的声音', async () => {
        const { host, dispose, actions } = setup();
        host.src = 'https://music.example/one.mp3';
        await host.play();
        await dispose();
        expect(actions).toContain('remove');
        expect(actions).not.toContain('pause');
    });
});
