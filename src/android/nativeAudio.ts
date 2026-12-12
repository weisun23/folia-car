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
const cacheRecovery = new WeakMap<HTMLAudioElement, (manualRetry: boolean) => boolean>();
const interruptedFailures = new WeakSet<HTMLAudioElement>();
const pendingResume = new WeakMap<HTMLAudioElement, { source: string; position: number }>();

/** 原生错误状态持续发布期间，失焦或外部暂停仍可撤回原来的播放意图。 */
export const isNativeRecoveryInterrupted = (element: HTMLAudioElement): boolean => interruptedFailures.has(element);

/** 仅给当前元素下一次换源传递断点，避免新签名先从头取流再等待元数据跳转。 */
export function prepareNativeRecoveryPosition(element: HTMLAudioElement, source: string, position: number): void {
    if (bindings.has(element) && /^https?:/i.test(source) && Number.isFinite(position) && position > 0) {
        pendingResume.set(element, { source, position });
    }
}

/** 仅原生缓存路径的解码／格式失败允许下一次同音质加载禁读缓存；普通网络错误不触发。 */
export const bypassNativeAudioCacheAfterFailure = (element: HTMLAudioElement, manualRetry = false): boolean => cacheRecovery.get(element)?.(manualRetry) ?? false;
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
    let lastNativeError: string | null = null;
    let failedPlayWhenReady = false;
    let lastNativeCode: string | undefined;
    let loadedContext: Record<string, unknown> | undefined;
    let bypassCacheKey: string | null = null;
    let failedCacheKey: string | null = null;
    cacheRecovery.set(element, manualRetry => {
        const cacheKey = loadedContext?.cacheKey;
        if (!/^https?:/i.test(source) || typeof cacheKey !== 'string' || !cacheKey) return false;
        if (!manualRetry && ![3, 4].includes(mediaError?.code ?? 0)) return false;
        if (manualRetry ? failedCacheKey !== cacheKey : !/^(ERROR_CODE_DECODING_|ERROR_CODE_PARSING_)/.test(lastNativeCode ?? '')
            || loadedContext?.cacheReadEnabled === false) return false;
        failedCacheKey = cacheKey;
        bypassCacheKey = cacheKey;
        return true;
    });
    const emit = (name: string) => { if (!disposed) element.dispatchEvent(new Event(name)); };
    // 官方视频只能读取IFrame轮询位置；不把Media3的稳定时钟外推用于远程嵌入播放器。
    const currentPosition = () => Math.min(duration || Infinity, position + (playing && !observedOnlySource(source) ? Math.max(0, clock() - positionAt) / 1000 : 0));
    const freezeClock = () => { position = currentPosition(); positionAt = clock(); };
    // Promise 返回时必须仍属于发起请求；同曲的播放/暂停意图也可能已经更新。
    const isCurrent = (expectedSource: string, expectedRequestId: string, intent?: number) => !disposed && source === expectedSource && requestId === expectedRequestId && (intent === undefined || playIntent === intent);
    const aborted = () => new DOMException('Playback intent changed', 'AbortError');
    const fail = (error: unknown, expectedSource: string, expectedRequestId: string, intent?: number, code = 2, nativeCode?: string) => {
        if (!isCurrent(expectedSource, expectedRequestId, intent)) return;
        playing = false;
        wantsPlay = false;
        mediaError = { code, message: error instanceof Error ? error.message : String(error) } as MediaError;
        console.warn('[AndroidAudio] 原生音频请求失败', { stage: 'request', code, ...(nativeCode ? { nativeCode } : {}) });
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
        if (state.error) {
            // 错误会清掉本地 wantsPlay；仍要识别之后同一错误快照里的原生暂停，不能重新抢焦点。
            if ((state.playWhenReady === false && (wantedPlay || wasPlaying || failedPlayWhenReady))
                || (state.suppressionReason ?? 0) > 0) {
                interruptedFailures.add(element);
            } else if (state.playWhenReady === true && state.suppressionReason === 0) {
                // 短暂的焦点抑制已解除且原生仍想播，保留这次恢复。
                interruptedFailures.delete(element);
            }
            failedPlayWhenReady = state.playWhenReady === true;
            const message = typeof state.error === 'string' ? state.error : state.error.message ?? 'Native playback error';
            const nativeCode = (typeof state.error === 'string' ? message : String(state.error.code ?? '')).match(/^ERROR_CODE_[A-Z0-9_]+/)?.[0];
            lastNativeCode = nativeCode;
            const signature = JSON.stringify([nativeCode, message]);
            // 原生每500ms会重发持久错误；同一请求的同一错误只进入一次恢复，错误清除后可再次报告。
            playing = false;
            wantsPlay = false;
            if (lastNativeError === signature) return;
            lastNativeError = signature;
            // 使用原生已提供的安全码名分类，解码/格式失败不能误提示为网络中断。
            const code = nativeCode?.includes('UNSUPPORTED') || nativeCode === 'ERROR_CODE_IO_INVALID_HTTP_CONTENT_TYPE'
                ? 4 : nativeCode?.startsWith('ERROR_CODE_DECODING_') || nativeCode?.startsWith('ERROR_CODE_PARSING_')
                    ? 3 : nativeCode?.startsWith('ERROR_CODE_IO_') ? 2 : 4;
            fail(message, source, state.requestId, undefined, code, nativeCode);
            return;
        }
        lastNativeError = null;
        failedPlayWhenReady = false;
        lastNativeCode = undefined;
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
        lastNativeError = null;
        failedPlayWhenReady = false;
        lastNativeCode = undefined;
        const intentAtLoad = playIntent;
        let context = options.getContext?.();
        // 标记只消费一次，且必须仍是原歌曲／音质；切歌不能把旧错误的禁读传给新曲。
        if (bypassCacheKey && context?.cacheKey === bypassCacheKey) context = { ...context, cacheReadEnabled: false };
        bypassCacheKey = null;
        loadedContext = context;
        pending = (async () => {
            const nativeSource = await (options.resolveSource?.(sourceToLoad) ?? sourceToLoad);
            if (!isCurrent(sourceToLoad, nextRequestId)) return;
            const current = await bridge.getState();
            if (!isCurrent(sourceToLoad, nextRequestId)) return;
            const reconnecting = current.source === nativeSource;
            const restoredPosition = reconnecting && Number.isFinite(current.position) ? current.position : position;
            // 出错后的重载由恢复控制器按最新意图决定是否 play，不能沿用出错时的 playWhenReady。
            const keepPlaying = reconnecting && !current.error && intentAtLoad === playIntent
                && Boolean(current.playWhenReady ?? current.playing);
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
        const resume = pendingResume.get(element);
        position = resume?.source === next ? resume.position : 0;
        pendingResume.delete(element);
        interruptedFailures.delete(element);
        positionAt = clock();
        duration = 0;
        buffered = 0;
        playing = false;
        wantsPlay = false;
        ended = false;
        readyState = 0;
        mediaError = null;
        lastNativeError = null;
        lastNativeCode = undefined;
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
    element.load = () => {
        // 显式load允许重试已失败的同一地址，正常就绪或正在加载的请求仍共享原任务。
        if (mediaError) {
            loadedSource = '';
            pending = null;
            readyState = 0;
            mediaError = null;
            lastNativeError = null;
            emit('loadstart');
        }
        if (source) void loadSource().catch(() => undefined);
    };
    element.play = async () => {
        if (!source) throw new DOMException('No native audio source', 'NotSupportedError');
        interruptedFailures.delete(element);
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
        cacheRecovery.delete(element);
        pendingResume.delete(element);
        interruptedFailures.delete(element);
    };
    bindings.set(element, dispose);
    // 与浏览器音频元素一致：暂停恢复时也准备元数据，不必等用户再次按播放。
    if (source) queueMicrotask(() => { if (!disposed) void loadSource().catch(() => undefined); });
    return dispose;
}
