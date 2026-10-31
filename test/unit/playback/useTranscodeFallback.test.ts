import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlaybackRecoveryTarget, TranscodeFallbackResult } from '@/types/playbackRecovery';
import type { SongResult } from '@/types';
import { useTranscodeFallback } from '@/hooks/useTranscodeFallback';

// 验证转码完成与失败都遵守歌曲身份，旧任务不能回填或跳过新歌。
const runtime = vi.hoisted(() => ({
    resolve: null as null | ((result: TranscodeFallbackResult) => void),
    register: vi.fn(),
    status: vi.fn(),
    songStart: 1,
    requests: 0,
}));
vi.mock('react', () => ({ useCallback: (fn: unknown) => fn, useRef: (value: unknown) => ({ current: value }), useEffect: () => undefined }));
vi.mock('@/services/playbackRecovery/mediaFailureClassifier', () => ({ classifyMediaElementFailure: () => ({ eligibleForTranscode: true }) }));
vi.mock('@/services/playbackRecovery/playableSourceService', () => ({
    cancelPlayableTranscode: vi.fn(),
    startPlayableTranscode: () => {
        runtime.requests += 1;
        return { requestId: 'request', result: new Promise<TranscodeFallbackResult>(resolve => { runtime.resolve = resolve; }) };
    },
}));
vi.mock('@/services/playbackRecovery/representationRegistry', () => ({ registerPlaybackRepresentation: runtime.register }));
vi.mock('@/stores/useAudioSettingsStore', () => ({ useAudioSettingsStore: (selector: (state: { enableTranscodeFallback: boolean }) => unknown) => selector({ enableTranscodeFallback: true }) }));
vi.mock('@/stores/usePlaybackStore', () => ({ usePlaybackStore: { getState: () => ({ playerState: 'PLAYING' }) } }));
vi.mock('@/stores/useStatusMessageStore', () => ({ setStatusMessage: runtime.status }));
vi.mock('@/utils/appPlaybackGuards', () => ({ getPlaybackSongKey: (song: SongResult) => song.id, isLocalPlaybackSong: () => true, isNavidromePlaybackSong: () => false }));
vi.mock('@/i18n/config', () => ({ default: { t: (key: string) => key } }));
vi.mock('@/components/app/playback/currentSong', () => ({ startOfAskedSong: () => runtime.songStart }));

const song = (id: string) => ({ id, name: id }) as SongResult;
const recovered = { ok: true, representation: { representationId: 'recovered', url: 'blob:recovered' } } as TranscodeFallbackResult;
const mount = () => {
    let target: PlaybackRecoveryTarget | null = { deck: 'A', role: 'active', song: song('one'), source: 'blob:failed' };
    const replace = vi.fn(() => true);
    const skip = vi.fn();
    const pendingResumeTimeRef = { current: null as number | null };
    const shouldAutoPlayRef = { current: false };
    const recover = useTranscodeFallback({
        audioSrc: 'blob:failed', localSongs: [], currentTime: { get: () => 12 } as never, pendingResumeTimeRef, shouldAutoPlayRef,
        getRecoveryTarget: () => target, replaceRecoverySource: replace, skipAfterPlaybackFailure: skip,
    });
    const audio = { currentSrc: 'blob:failed', currentTime: 10, paused: false, ended: false } as HTMLAudioElement;
    return { start: () => recover(audio), moveTo: (next: PlaybackRecoveryTarget | null) => { target = next; }, replace, skip, pendingResumeTimeRef, shouldAutoPlayRef };
};

describe('转码结果身份保护', () => {
    afterEach(() => vi.unstubAllGlobals());
    beforeEach(() => {
        vi.clearAllMocks();
        runtime.songStart = 1;
        runtime.requests = 0;
        vi.stubGlobal('window', { electron: { requestTranscodeFallback: vi.fn() } });
    });

    it('已失败源重播时继续跳过而不重复转码，不能吞掉其他曲目的新请求', async () => {
        const request = mount();
        request.start();
        runtime.resolve!({ ok: false, errorCode: 'DECODE_FAILED' } as TranscodeFallbackResult);
        await Promise.resolve();
        expect(request.skip).toHaveBeenCalledTimes(1);
        request.skip.mockClear();
        runtime.status.mockClear();
        runtime.songStart += 1;
        expect(request.start()).toBe(true);
        expect(request.skip).toHaveBeenCalledTimes(1);
        expect(runtime.requests).toBe(1);
        expect(runtime.status).not.toHaveBeenCalled();
        request.moveTo({ deck: 'A', role: 'active', song: song('two'), source: 'blob:failed' });
        request.start();
        expect(runtime.requests).toBe(2);
        runtime.resolve!(recovered);
        await Promise.resolve();
    });

    it('同一首同一地址重新起播时，旧转码也不能消费新的起播意图', async () => {
        const request = mount();
        request.start();
        runtime.songStart += 1;
        runtime.resolve!(recovered);
        await Promise.resolve();
        expect(request.replace).not.toHaveBeenCalled();
        expect(request.pendingResumeTimeRef.current).toBeNull();
        expect(request.shouldAutoPlayRef.current).toBe(false);
        expect(request.skip).not.toHaveBeenCalled();
    });

    it('当前失败源恢复后保留位置与播放意图', async () => {
        const request = mount();
        expect(request.start()).toBe(true);
        runtime.resolve!(recovered);
        await Promise.resolve();
        expect(request.replace).toHaveBeenCalledWith(expect.anything(), 'blob:failed', 'blob:recovered');
        expect(request.pendingResumeTimeRef.current).toBe(12);
        expect(request.shouldAutoPlayRef.current).toBe(true);
        expect(request.skip).not.toHaveBeenCalled();
    });

    it.each([recovered, { ok: false, errorCode: 'DECODE_FAILED' } as TranscodeFallbackResult])('切歌后拒绝迟到成功或失败：%j', async result => {
        const request = mount();
        request.start();
        request.moveTo({ deck: 'A', role: 'active', song: song('two'), source: 'blob:failed' });
        runtime.resolve!(result);
        await Promise.resolve();
        expect(request.replace).not.toHaveBeenCalled();
        expect(runtime.register).not.toHaveBeenCalled();
        expect(request.pendingResumeTimeRef.current).toBeNull();
        expect(request.shouldAutoPlayRef.current).toBe(false);
        expect(request.skip).not.toHaveBeenCalled();
        expect(runtime.status).toHaveBeenCalledTimes(1);
    });
});
