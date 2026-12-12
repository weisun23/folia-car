import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PlayerState } from '../../../src/types';
const androidRuntime = vi.hoisted(() => ({ enabled: false }));
vi.mock('../../../src/android/nativeBridge', async importOriginal => ({
    ...await importOriginal<object>(), isAndroidCar: () => androidRuntime.enabled,
}));

// test/unit/playback/transcodeAutoplayIntent.test.ts
// 仓库的 vitest 跑在 node 环境，没有 jsdom，也没有 testing-library：按 usePersonalFmModeController
// 的做法就地复刻 useRef/useEffect/useCallback，直接驱动 usePlaybackAudioBridge 的真实实现，
// 只断言自动播放 effect 对「这一路 source 已经失败、转码正在进行中」的处理。

const reactHooks = vi.hoisted(() => {
    const refs: { current: unknown }[] = [];
    const effects: Array<() => unknown> = [];
    let cursor = 0;
    return {
        refs,
        effects,
        startRender() {
            cursor = 0;
            effects.length = 0;
        },
        useRef(initial: unknown) {
            refs[cursor] ??= { current: initial };
            return refs[cursor++];
        },
        flush() {
            effects.forEach(effect => { effect(); });
        },
    };
});

vi.mock('react', () => ({
    useCallback: (callback: unknown) => callback,
    useMemo: (factory: () => unknown) => factory(),
    useRef: (initial: unknown) => reactHooks.useRef(initial),
    useEffect: (effect: () => unknown) => { reactHooks.effects.push(effect); },
}));

const playbackState = vi.hoisted(() => ({
    audioSrc: null as string | null,
    currentSong: null,
    playerState: null as PlayerState | null,
    replayGainMode: 'off',
}));
const setPlayerStateMock = vi.hoisted(() => vi.fn());
vi.mock('../../../src/stores/usePlaybackStore', () => ({
    usePlaybackStore: Object.assign((selector: (state: typeof playbackState) => unknown) => selector(playbackState), {
        getState: () => playbackState,
    }),
    setPlayerState: setPlayerStateMock,
}));
vi.mock('../../../src/stores/useAudioSettingsStore', () => ({
    useAudioSettingsStore: (selector: (state: Record<string, unknown>) => unknown) => selector({
        enableMediaCache: false,
        audioEqualizerSettings: { enabled: false, effects: {}, bands: [] },
    }),
}));
vi.mock('../../../src/stores/useAppViewStore', () => ({
    useAppViewStore: (selector: (state: Record<string, unknown>) => unknown) => selector({
        isPanelOpen: false,
        panelTab: 'queue',
    }),
}));
vi.mock('../../../src/stores/useStatusMessageStore', () => ({ setStatusMessage: vi.fn() }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../../../src/utils/appPlaybackGuards', () => ({ resolveNavidromePlaybackCarrier: () => null }));
vi.mock('../../../src/utils/replayGain', () => ({ calculateReplayGain: () => ({ linearGain: 1 }) }));
vi.mock('../../../src/services/audioEqualizerGraph', () => ({
    applyAudioEqualizerSettings: vi.fn(),
    planAudioEqualizerApply: () => ({ defer: false, timeConstant: 0.015 }),
}));
vi.mock('../../../src/services/playbackGraph', () => ({ buildPlaybackGraph: vi.fn() }));
vi.mock('../../../src/services/playedTrackCache', () => ({ cachePlayedTrackAssets: vi.fn() }));
vi.mock('../../../src/services/playbackDeckGraph', () => ({ rampGain: vi.fn() }));
vi.mock('../../../src/services/volumeBalance/balancePlay', () => ({ createBalancePlay: () => ({ apply: () => null, reset: () => undefined }) }));
vi.mock('../../../src/services/volumeBalance/balanceRecords', () => ({ onBalanceRecord: () => () => undefined }));

const { usePlaybackAudioBridge } = await import('../../../src/components/app/playback/bridges/usePlaybackAudioBridge');
const { consumeProgrammaticPause } = await import('../../../src/services/playbackFade');

const FAILED_SRC = 'blob:folia/undecodable-track';

const createDeck = (error: { code: number } | null) => ({
    error,
    paused: true,
    ended: false,
    getAttribute: (name: string) => (name === 'src' ? FAILED_SRC : null),
    play: vi.fn(() => Promise.resolve()),
    pause: vi.fn(),
    load: vi.fn(),
});

const renderBridge = (
    deck: ReturnType<typeof createDeck>, shouldAutoPlayRef: { current: boolean },
    lyricsLoading = false, source = FAILED_SRC, volume = 1,
) => {
    playbackState.audioSrc = source;
    reactHooks.startRender();
    usePlaybackAudioBridge({
        audioRef: { current: deck as unknown as HTMLAudioElement },
        localSongs: [],
        isLyricsLoading: lyricsLoading,
        shouldAutoPlayRef,
        audioContextRef: { current: null },
        analyserRef: { current: null },
        gainNodeRef: { current: null },
        connectSource: () => true,
        getActiveChain: () => null,
        suppressAutoplayRef: { current: false },
        isAutoplayHeld: false,
        syncOutputGain: vi.fn(),
        getTargetPlaybackVolume: () => volume,
        getCoverUrl: () => null,
    } as never);
    reactHooks.flush();
};

describe('autoplay intent while a failed source is being transcoded', () => {
    beforeEach(() => {
        androidRuntime.enabled = false;
        playbackState.playerState = PlayerState.IDLE;
        reactHooks.refs.length = 0;
        setPlayerStateMock.mockClear();
        // node 环境下没有可写的 localStorage，被测 hook 会往里写 replaygain 模式。
        globalThis.localStorage = { setItem: () => {}, getItem: () => null } as never;
    });

    it('keeps the intent instead of spending it on a deck that already errored', () => {
        const deck = createDeck({ code: 4 });
        const shouldAutoPlayRef = { current: true };

        renderBridge(deck, shouldAutoPlayRef);

        expect(deck.play).not.toHaveBeenCalled();
        // The transcode fallback re-points this deck once FFmpeg is done; that commit is the one
        // meant to start it, and it can only do so if the intent is still standing.
        expect(shouldAutoPlayRef.current).toBe(true);
    });

    it('still starts a healthy deck', () => {
        const deck = createDeck(null);
        const shouldAutoPlayRef = { current: true };

        renderBridge(deck, shouldAutoPlayRef);

        expect(deck.play).toHaveBeenCalledTimes(1);
        expect(shouldAutoPlayRef.current).toBe(false);
    });
    it('Android starts a loaded source while lyrics are still loading', () => {
        androidRuntime.enabled = true;
        const deck = createDeck(null);
        const intent = { current: true };
        renderBridge(deck, intent, true);
        expect(deck.play).toHaveBeenCalledTimes(1);
        expect(intent.current).toBe(false);
    });
    it('Web keeps its existing lyrics loading gate', () => {
        const deck = createDeck(null);
        const intent = { current: true };
        renderBridge(deck, intent, true);
        expect(deck.play).not.toHaveBeenCalled();
        expect(intent.current).toBe(true);
    });

    it.each([true, false])('Android 起播被取消后调音量，仅保留未被用户撤销的重试，手动暂停=%s', async paused => {
        androidRuntime.enabled = true;
        const deck = createDeck(null);
        const intent = { current: true };
        let abort!: () => void;
        deck.play.mockImplementationOnce(() => new Promise<void>((_, reject) => {
            abort = () => reject(new DOMException('Playback intent changed', 'AbortError'));
        }));
        deck.pause.mockImplementation(() => {
            intent.current = false;
            playbackState.playerState = PlayerState.PAUSED;
        });

        renderBridge(deck, intent);
        expect(deck.play).toHaveBeenCalledOnce();
        if (paused) deck.pause();
        // 原生 play 比暂停动作晚返回；未手动暂停时，同类中断仍应保留切源重试。
        abort();
        await new Promise(resolve => setTimeout(resolve, 0));
        renderBridge(deck, intent, false, FAILED_SRC, 0.4);
        expect(deck.play).toHaveBeenCalledTimes(paused ? 1 : 2);
        expect(intent.current).toBe(false);
    });

    it('恢复旧源后点击新歌，同步原生 pause 不能消费新歌的起播意图', () => {
        androidRuntime.enabled = true;
        const deck = createDeck(null);
        const intent = { current: false };
        // Activity 重建后先恢复上一首；暂停的恢复不应自动播放。
        renderBridge(deck, intent, true, 'folia-cache://restored-track-c');
        // NativeAudio.pause 总是同步发送 pause；沿 App 当前 onPause 的实际消费规则处理。
        deck.pause.mockImplementation(() => {
            if (consumeProgrammaticPause(deck as unknown as HTMLMediaElement)) return;
            if (deck.error) return;
            intent.current = false;
        });
        intent.current = true;
        renderBridge(deck, intent, true);
        expect(deck.pause).toHaveBeenCalledOnce();
        expect(deck.load).toHaveBeenCalledOnce();
        expect(deck.play).toHaveBeenCalledOnce();
        // 内部暂停标记只能消费一次，之后用户真正暂停仍要清除起播意图。
        expect(consumeProgrammaticPause(deck as unknown as HTMLMediaElement)).toBe(false);
        intent.current = true;
        deck.pause();
        expect(intent.current).toBe(false);
    });

    it('Web 已暂停切源不留下标记，不能吞掉下一次用户暂停', () => {
        const deck = createDeck(null);
        const intent = { current: false };
        renderBridge(deck, intent, true, 'blob:previous');
        renderBridge(deck, intent, true);
        expect(deck.pause).toHaveBeenCalledOnce();
        expect(deck.play).not.toHaveBeenCalled();
        expect(consumeProgrammaticPause(deck as unknown as HTMLMediaElement)).toBe(false);
    });

    it('Android 暂停状态切源但没有起播意图时仍保持暂停', () => {
        androidRuntime.enabled = true;
        const deck = createDeck(null);
        const intent = { current: false };
        renderBridge(deck, intent, true, 'folia-cache://previous');
        deck.pause.mockImplementation(() => { consumeProgrammaticPause(deck as unknown as HTMLMediaElement); });
        renderBridge(deck, intent, true);
        expect(deck.play).not.toHaveBeenCalled();
        expect(intent.current).toBe(false);
    });
});
