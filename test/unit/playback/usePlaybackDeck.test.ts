import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SongResult } from '@/types';
import { usePlaybackDeck } from '@/components/app/playback/bridges/usePlaybackDeck';

// 单路播放器仍绑定 Native Media3；恢复源必须属于当前元素和当前失败地址。
const runtime = vi.hoisted(() => ({
    song: null as SongResult | null,
    source: 'https://audio.test/failed',
    askedSongKey: 'online:netease:one',
    setAudioSrc: vi.fn(),
    bindAndroidAudioDeck: vi.fn(),
    connectPlaybackDeck: vi.fn(() => ({ source: { disconnect: vi.fn() }, replayGain: { disconnect: vi.fn() }, balanceMeter: { play: () => null } })),
}));
vi.mock('react', () => ({
    useCallback: (fn: unknown) => fn,
    useRef: (value: unknown) => ({ current: value }),
    useEffect: () => undefined,
}));
vi.mock('@/android/playbackBridge', () => ({ bindAndroidAudioDeck: runtime.bindAndroidAudioDeck }));
vi.mock('@/services/playbackDeckGraph', () => ({ connectPlaybackDeck: runtime.connectPlaybackDeck }));
vi.mock('@/services/volumeBalance/balanceRecords', () => ({ learnPlayedSong: vi.fn() }));
vi.mock('@/services/volumeBalance/balanceMeter', () => ({ onPlayWrapped: vi.fn() }));
vi.mock('@/components/app/playback/currentSong', () => ({ askedSongKeyRef: { get current() { return runtime.askedSongKey; } } }));
vi.mock('@/stores/usePlaybackStore', () => {
    const state = () => ({ currentSong: runtime.song, audioSrc: runtime.source, playerState: 'PAUSED', replayGainMode: 'off', setAudioSrc: runtime.setAudioSrc });
    return { usePlaybackStore: Object.assign((selector: (value: ReturnType<typeof state>) => unknown) => selector(state()), { getState: state }) };
});

const element = (source: string) => ({ currentSrc: source, getAttribute: () => source, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as HTMLAudioElement;
const createDeck = () => {
    const audioRef = { current: null as HTMLAudioElement | null };
    return { audioRef, deck: usePlaybackDeck(audioRef, { current: null }) };
};

describe('单路普通播放基础', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        runtime.song = { id: 'one', name: '歌曲', sourceRef: { kind: 'online', providerId: 'netease', mediaId: 'one' } } as SongResult;
        runtime.source = 'https://audio.test/failed';
        runtime.askedSongKey = 'online:netease:one';
    });

    it('store 已切歌或切源而 DOM 未提交时，不恢复旧错误', () => {
        const { deck } = createDeck();
        const audio = element('https://audio.test/failed');
        deck.registerAudio(audio);
        runtime.song = { ...runtime.song!, id: 'two', sourceRef: { kind: 'online', providerId: 'netease', mediaId: 'two' } };
        expect(deck.getRecoveryTarget(audio)).toBeNull();
        expect(deck.replaceRecoverySource(audio, 'https://audio.test/failed', 'blob:late')).toBe(false);
        expect(runtime.setAudioSrc).not.toHaveBeenCalled();
    });

    it('新播放请求已发出但 store 和 DOM 仍是旧歌时，不恢复旧地址', () => {
        const { deck } = createDeck();
        const audio = element('https://audio.test/failed');
        deck.registerAudio(audio);
        runtime.askedSongKey = 'online:netease:two';
        expect(deck.getRecoveryTarget(audio)).toBeNull();
        expect(deck.replaceRecoverySource(audio, 'https://audio.test/failed', 'blob:late')).toBe(false);
        expect(runtime.setAudioSrc).not.toHaveBeenCalled();
    });

    it('同一歌曲的新地址尚未落 DOM 时，不拿旧元素地址覆盖新地址', () => {
        const { deck } = createDeck();
        const audio = element('https://audio.test/failed');
        deck.registerAudio(audio);
        runtime.source = 'https://audio.test/new';
        expect(deck.getRecoveryTarget(audio)).toBeNull();
        expect(deck.replaceRecoverySource(audio, 'https://audio.test/failed', 'blob:late')).toBe(false);
        expect(runtime.setAudioSrc).not.toHaveBeenCalled();
    });

    it('元素替换时移除旧结束监听并重新连接当前音源', () => {
        const { deck } = createDeck();
        const first = element('https://audio.test/failed');
        const second = element('https://audio.test/new');
        deck.registerAudio(first);
        deck.connectSource({} as AudioContext, {} as AudioNode);
        const oldChain = deck.getActiveChain()!;
        deck.registerAudio(second);
        expect(first.removeEventListener).toHaveBeenCalledWith('ended', expect.any(Function));
        expect(oldChain.source.disconnect).toHaveBeenCalledOnce();
        expect(runtime.connectPlaybackDeck).toHaveBeenCalledTimes(2);
        deck.registerAudio(null);
        expect(second.removeEventListener).toHaveBeenCalledWith('ended', expect.any(Function));
    });

    it('将唯一元素绑定为 Android A 路并只创建一次普通音频链', () => {
        const { audioRef, deck } = createDeck();
        const audio = element('https://audio.test/one');
        deck.registerAudio(audio);
        expect(audioRef.current).toBe(audio);
        expect(runtime.bindAndroidAudioDeck).toHaveBeenCalledWith(audio, 'A');
        expect(deck.connectSource({} as AudioContext, {} as AudioNode)).toBe(true);
        expect(deck.connectSource({} as AudioContext, {} as AudioNode)).toBe(true);
        expect(runtime.connectPlaybackDeck).toHaveBeenCalledOnce();
    });

    it('无元素时不建音频链，卸载时清除 Native 元素绑定', () => {
        const { audioRef, deck } = createDeck();
        expect(deck.connectSource({} as AudioContext, {} as AudioNode)).toBe(false);
        deck.registerAudio(null);
        expect(audioRef.current).toBeNull();
        expect(runtime.bindAndroidAudioDeck).toHaveBeenCalledWith(null, 'A');
        expect(runtime.connectPlaybackDeck).not.toHaveBeenCalled();
    });

    it('恢复目标始终为当前歌曲，拒绝已更换元素或地址的迟到结果', () => {
        const { deck } = createDeck();
        const audio = element('https://audio.test/failed');
        deck.registerAudio(audio);
        expect(deck.getRecoveryTarget(audio)).toMatchObject({ role: 'active', song: runtime.song, source: 'https://audio.test/failed' });
        expect(deck.replaceRecoverySource(audio, 'https://audio.test/stale', 'blob:recovered')).toBe(false);
        expect(runtime.setAudioSrc).not.toHaveBeenCalled();
        expect(deck.replaceRecoverySource(audio, 'https://audio.test/failed', 'blob:recovered')).toBe(true);
        expect(runtime.setAudioSrc).toHaveBeenCalledWith('blob:recovered');
        deck.registerAudio(element('https://audio.test/new'));
        runtime.setAudioSrc.mockClear();
        expect(deck.getRecoveryTarget(audio)).toBeNull();
        expect(deck.replaceRecoverySource(audio, 'https://audio.test/failed', 'blob:late')).toBe(false);
        expect(runtime.setAudioSrc).not.toHaveBeenCalled();
    });
});
