import type { FoliaCarPlugin, NativePlaybackState } from './nativeBridge';

// 在现有音频元素上接原生声音，保留官方队列、恢复、进度与歌词所读取的 HTMLAudioElement 契约。
type NativeAudioOptions = {
    resolveSource?: (source: string) => Promise<string>;
    getContext?: () => Record<string, unknown>;
    onLoaded?: () => void;
    clock?: () => number;
};

/** 每个真实 DOM 元素只绑定一次；React ref 再次交接不能重复创建订阅。 */
const bindings = new WeakMap<HTMLAudioElement, () => Promise<void>>();
// 应用控制标识不是连续音频流，时间只能来自实际原生后端状态。
const observedOnlySource = (value: string): boolean => !/^(?:https?:|content:|file:|blob:|data:)/i.test(value);

export function attachNativeAudio(element: HTMLAudioElement, deckId: string, bridge: FoliaCarPlugin, options: NativeAudioOptions = {}): () => Promise<void> {
    const previousBinding = bindings.get(element);
    if (previousBinding) return previousBinding;
    const clock = options.clock ?? (() => performance.now());
    const getAttribute = element.getAttribute.bind(element);
    const setAttribute = element.setAttribute.bind(element);
    const removeAttribute = element.removeAttribute.bind(element);
    let source = getAttribute('src') ?? '';
    let loadedSource = '';
    let requestId = '';
    let sequence = 0;
    let lastStateSequence = -1;
    let playIntent = 0;
    let seekIntent = 0;
    let volumeIntent = 0;
    let loopIntent = 0;
    const identity = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    let disposed = false;
    let pending: Promise<void> | null = null;
    let position = 0;
    let positionAt = clock();
    let duration = 0;
    let buffered = 0;
    let playing = false;
    let wantsPlay = false;
    let bufferingState = false;
    let ended = false;
    let readyState = 0;
    let volume = 1;
    let muted = false;
    let loop = getAttribute('loop') !== null;
    let mediaError: MediaError | null = null;
    const emit = (name: string) => { if (!disposed) element.dispatchEvent(new Event(name)); };
    // 官方视频只能读取IFrame轮询位置；不把Media3的稳定时钟外推用于远程嵌入播放器。
    const currentPosition = () => Math.min(duration || Infinity, position + (playing && !observedOnlySource(source) ? Math.max(0, clock() - positionAt) / 1000 : 0));
    const freezeClock = () => { position = currentPosition(); positionAt = clock(); };
    // Promise 返回时必须仍属于发起请求；同曲的播放/暂停意图也可能已经更新。
    const isCurrent = (expectedSource: string, expectedRequestId: string, intent?: number) => !disposed && source === expectedSource && requestId === expectedRequestId && (intent === undefined || playIntent === intent);
    const aborted = () => new DOMException('Playback intent changed', 'AbortError');
    const fail = (error: unknown, expectedSource: string, expectedRequestId: string, intent?: number) => {
        if (!isCurrent(expectedSource, expectedRequestId, intent)) return;
        playing = false;
        wantsPlay = false;
        mediaError = { code: 2, message: error instanceof Error ? error.message : String(error) } as MediaError;
        console.warn('[AndroidAudio] 原生音频请求失败', { deckId, requestId }, error);
        emit('error');
    };

    const acceptState = (state: NativePlaybackState) => {
        if (disposed || state.deckId !== deckId || state.requestId !== requestId) return;
        if (state.stateSequence !== undefined && state.stateSequence <= lastStateSequence) return;
        if (state.stateSequence !== undefined) lastStateSequence = state.stateSequence;
        const wantedPlay = wantsPlay;
        const wasPlaying = playing;
        const wasEnded = ended;
        const previousDuration = duration;
        position = Number.isFinite(state.position) ? Math.max(0, state.position) : position;
        positionAt = clock();
        duration = Number.isFinite(state.duration) ? Math.max(0, state.duration) : duration;
        buffered = Number.isFinite(state.buffered) ? Math.max(0, state.buffered) : 0;
        playing = state.playing;
        wantsPlay = state.playWhenReady ?? state.playing;
        ended = state.ended;
        if (state.error) { fail(typeof state.error === 'string' ? state.error : state.error.message ?? 'Native playback error', source, state.requestId); return; }
        mediaError = null;
        if (duration > 0 && readyState === 0) {
            readyState = 4;
            emit('loadedmetadata');
            emit('loadeddata');
            emit('canplay');
            const loadedSource = source;
            queueMicrotask(() => { if (isCurrent(loadedSource, state.requestId)) options.onLoaded?.(); });
        }
        if (duration !== previousDuration) emit('durationchange');
        if (wantsPlay !== wantedPlay) emit(wantsPlay ? 'play' : 'pause');
        if (playing && !wasPlaying) emit('playing');
        if (state.buffering && !bufferingState) emit('waiting');
        bufferingState = Boolean(state.buffering);
        emit('timeupdate');
        if (ended && !wasEnded) emit('ended');
    };

    const loadSource = (): Promise<void> => {
        if (!source || disposed) return Promise.resolve();
        if (loadedSource === source && pending) return pending;
        if (loadedSource === source && readyState > 0) return Promise.resolve();
        const sourceToLoad = source;
        loadedSource = source;
        const nextRequestId = `${identity}:${deckId}:${++sequence}`;
        requestId = nextRequestId;
        const intentAtLoad = playIntent;
        const context = options.getContext?.();
        pending = (async () => {
            const nativeSource = await (options.resolveSource?.(sourceToLoad) ?? sourceToLoad);
            if (!isCurrent(sourceToLoad, nextRequestId)) return;
            const current = await bridge.getState();
            if (!isCurrent(sourceToLoad, nextRequestId)) return;
            const reconnecting = current.source === nativeSource;
            const restoredPosition = reconnecting && Number.isFinite(current.position) ? current.position : position;
            const keepPlaying = reconnecting && intentAtLoad === playIntent && Boolean(current.playWhenReady ?? current.playing);
            const state = await bridge.load({ deckId, requestId: nextRequestId, source: nativeSource, position: restoredPosition, playWhenReady: keepPlaying, loop, context });
            if (isCurrent(sourceToLoad, nextRequestId, intentAtLoad) && state?.requestId) acceptState(state);
        })().catch(error => {
            fail(error, sourceToLoad, nextRequestId);
            throw error;
        });
        return pending;
    };

    const changeSource = (value: string) => {
        const next = String(value ?? '');
        if (source === next) return;
        const removedRequest = requestId;
        const hadLoadedSource = Boolean(loadedSource);
        source = next;
        playIntent++;
        requestId = `${identity}:cleared:${++sequence}`;
        loadedSource = '';
        pending = null;
        position = 0;
        positionAt = clock();
        duration = 0;
        buffered = 0;
        playing = false;
        wantsPlay = false;
        ended = false;
        readyState = 0;
        mediaError = null;
        emit(next ? 'loadstart' : 'emptied');
        if (next) queueMicrotask(() => { if (!disposed && source === next) void loadSource().catch(() => undefined); });
        else if (hadLoadedSource) {
            const clearedRequest = requestId;
            void bridge.pause({ deckId, requestId: removedRequest }).catch(error => fail(error, next, clearedRequest));
        }
    };

    const updateVolume = () => {
        if (!loadedSource) return;
        const expectedSource = source;
        const expectedRequestId = requestId;
        const intent = ++volumeIntent;
        void bridge.setVolume({ volume, muted }).catch(error => {
            if (intent === volumeIntent) fail(error, expectedSource, expectedRequestId);
        });
    };

    // 隐藏节点自身的浏览器事件不能覆盖原生状态；原生事件是下面主动分发的非 trusted 事件。
    const browserEvents = ['loadstart', 'loadedmetadata', 'loadeddata', 'durationchange', 'canplay', 'error', 'emptied', 'play', 'playing', 'pause', 'timeupdate', 'ended', 'waiting'];
    const stopBrowserEvent = (event: Event) => { if (event.isTrusted) event.stopImmediatePropagation(); };
    for (const name of browserEvents) element.addEventListener(name, stopBrowserEvent, true);
    // 不让隐藏的 Chromium 音频节点再预取一次文件或成为第二个发声引擎。
    removeAttribute('src');
    element.getAttribute = name => name.toLowerCase() === 'src' ? source || null : getAttribute(name);
    element.setAttribute = (name, value) => { if (name.toLowerCase() === 'src') changeSource(value); else setAttribute(name, value); };
    element.removeAttribute = name => { if (name.toLowerCase() === 'src') changeSource(''); else removeAttribute(name); };
    Object.defineProperties(element, {
        src: { configurable: true, get: () => source, set: changeSource },
        currentSrc: { configurable: true, get: () => source },
        currentTime: {
            configurable: true,
            get: currentPosition,
            set: (value: number) => {
                if (!Number.isFinite(value)) return;
                position = Math.max(0, value);
                positionAt = clock();
                ended = false;
                if (loadedSource) {
                    const expectedSource = source;
                    const expectedRequestId = requestId;
                    const intent = ++seekIntent;
                    void bridge.seek({ deckId, position }).then(() => {
                        if (!isCurrent(expectedSource, expectedRequestId) || intent !== seekIntent) return;
                        emit('seeked');
                        emit('timeupdate');
                    }).catch(error => { if (intent === seekIntent) fail(error, expectedSource, expectedRequestId); });
                }
            },
        },
        duration: { configurable: true, get: () => duration },
        paused: { configurable: true, get: () => !wantsPlay },
        ended: { configurable: true, get: () => ended },
        readyState: { configurable: true, get: () => readyState },
        networkState: { configurable: true, get: () => source ? 1 : 0 },
        error: { configurable: true, get: () => mediaError },
        buffered: { configurable: true, get: () => ({ length: buffered > 0 ? 1 : 0, start: () => 0, end: () => buffered }) },
        volume: { configurable: true, get: () => volume, set: (value: number) => {
            volume = Math.max(0, Math.min(1, Number(value) || 0));
            updateVolume();
        } },
        muted: { configurable: true, get: () => muted, set: (value: boolean) => {
            muted = Boolean(value);
            updateVolume();
        } },
        loop: { configurable: true, get: () => loop, set: (value: boolean) => {
            loop = Boolean(value);
            if (loadedSource) {
                const expectedSource = source;
                const expectedRequestId = requestId;
                const intent = ++loopIntent;
                void bridge.setLoop({ loop }).catch(error => { if (intent === loopIntent) fail(error, expectedSource, expectedRequestId); });
            }
        } },
    });
    element.load = () => { if (source) void loadSource().catch(() => undefined); };
    element.play = async () => {
        if (!source) throw new DOMException('No native audio source', 'NotSupportedError');
        const intent = ++playIntent;
        const intendedSource = source;
        const loading = loadSource();
        const intendedRequestId = requestId;
        let loaded = false;
        try {
            await loading;
            loaded = true;
            if (!isCurrent(intendedSource, intendedRequestId, intent)) throw aborted();
            await bridge.setVolume({ volume, muted });
            if (!isCurrent(intendedSource, intendedRequestId, intent)) throw aborted();
            const state = await bridge.play({ deckId });
            if (!isCurrent(intendedSource, intendedRequestId, intent)) throw aborted();
            if (state && typeof state === 'object' && 'requestId' in state) { acceptState(state as NativePlaybackState); return; }
            if (observedOnlySource(intendedSource)) throw new Error('Delegated native player did not provide playback state');
            freezeClock();
            playing = true;
            wantsPlay = true;
            ended = false;
            emit('play');
            emit('playing');
        } catch (error) {
            // 官方调用方忽略 AbortError，避免把旧曲失败当成新曲需要恢复的错误。
            if (!isCurrent(intendedSource, intendedRequestId, intent)) throw aborted();
            if (loaded) fail(error, intendedSource, intendedRequestId, intent);
            throw error;
        }
    };
    element.pause = () => {
        const intent = ++playIntent;
        freezeClock();
        playing = false;
        wantsPlay = false;
        const expectedSource = source;
        const expectedRequestId = requestId;
        if (loadedSource) void bridge.pause({ deckId }).then(value => {
            if (isCurrent(expectedSource, expectedRequestId, intent) && value && typeof value === 'object' && 'requestId' in value) acceptState(value as NativePlaybackState);
        }).catch(error => fail(error, expectedSource, expectedRequestId, intent));
        emit('pause');
    };
    const subscription = bridge.addListener('playbackState', acceptState);
    const dispose = async () => {
        disposed = true;
        await (await subscription).remove();
        for (const name of browserEvents) element.removeEventListener(name, stopBrowserEvent, true);
        bindings.delete(element);
    };
    bindings.set(element, dispose);
    // 与浏览器音频元素一致：暂停恢复时也准备元数据，不必等用户再次按播放。
    if (source) queueMicrotask(() => { if (!disposed) void loadSource().catch(() => undefined); });
    return dispose;
}
