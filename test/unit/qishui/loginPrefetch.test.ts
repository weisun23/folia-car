import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readProviderAccount } from '@/library/core/account/providerAccountDeps.service';
import { loadOnlineSongAudioSource } from '@/services/onlinePlayback';
import { omni } from '@/services/onlineMusic/omni';
import { normalizeQishuiSong } from '@/services/onlineMusic/qishui/qishuiNormalize';
import { clearQishuiPlayback } from '@/services/onlineMusic/qishui/qishuiPlayback';
import { clearPrefetchRuntime, getPrefetchedData, prefetchNearbySongs, resolvePrefetchAudioUrl, updatePrefetchedAudioUrl } from '@/services/prefetchService';
import { useOnlineProviderAccountStore } from '@/stores/useOnlineProviderAccountStore';
import { usePlaybackStore } from '@/stores/usePlaybackStore';
import type { LyricData } from '@/types';
import { track } from './fixtures';

// 只替换 IPC 与磁盘边界，实际运行 Omni、账号确认后的读取、预取及当前音源选择，不使用真实账号。
const cache = vi.hoisted(() => ({ readLyrics: vi.fn<() => Promise<LyricData | null>>() }));
vi.mock('@/services/onlineMusic/providerAccountCache', () => ({
    loadProviderAccountSnapshot: async () => null,
    saveProviderAccountSnapshot: async (_providerId: string, value: object) => ({ version: 1, savedAt: Date.now(), ...value }),
    clearProviderAccountSnapshot: async () => {},
}));
vi.mock('@/services/onlineMusic/resourceCache', async importOriginal => ({
    ...await importOriginal<typeof import('@/services/onlineMusic/resourceCache')>(),
    hasCachedSongAudio: async () => false,
    getCachedSongAudioBlob: async () => null,
    getCachedSongReplayGain: async () => undefined,
    getSongCacheWithLegacyMigration: () => cache.readLyrics(),
}));

/** 汽水 IPC 合成响应仅改变本次测试账号，不提供任何真实凭据。 */
const createBridge = (signedInPreview = false, playlistsFail = false) => {
    let signedIn = false;
    const request = vi.fn(async (operation: string) => {
        if (operation === 'audio') return { ok: true, data: {
            url: signedIn ? 'https://audio.test/account-source' : 'https://audio.test/guest-preview',
            quality: 'standard', fetchedAt: Date.now(), preview: !signedIn || signedInPreview,
        } };
        if (operation === 'login_qr_check') { signedIn = true; return { ok: true, data: { state: 'confirmed' } }; }
        if (operation === 'login_qr_cancel') return { ok: true, data: null };
        if (operation === 'login_status') return { ok: true, data: {
            id: 'fixture-user', nickname: '测试账号', isVip: !signedInPreview,
        } };
        if (operation === 'user_playlists') return playlistsFail
            ? { ok: false, error: { code: 'network', message: '测试歌单暂不可读' } }
            : { ok: true, data: { items: [], hasMore: false, nextOffset: 0 } };
        if (operation === 'liked_songs') return { ok: true, data: { ids: [], whole: true } };
        throw new Error(`未预期的测试操作：${operation}`);
    });
    vi.stubGlobal('window', { electron: { qishuiRequest: request }, requestIdleCallback: true });
    return request;
};

beforeEach(() => {
    clearPrefetchRuntime();
    clearQishuiPlayback();
    useOnlineProviderAccountStore.setState({ activeProviderId: 'qishui', accounts: {} });
    useOnlineProviderAccountStore.getState().clearAccount('qishui');
    usePlaybackStore.setState({ replayGainMode: 'off', currentSong: null, audioSrc: null });
    cache.readLyrics.mockReset().mockResolvedValue(null);
});
afterEach(() => {
    clearPrefetchRuntime();
    clearQishuiPlayback();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('汽水同平台登录后的预取音源', () => {
    it.each([[false, false], [true, false], [false, true]])(
        '登录成功重新取源且不改真实权限（仍试听=%s，歌单失败=%s）', async (signedInPreview, playlistsFail) => {
            createBridge(signedInPreview, playlistsFail);
            const song = normalizeQishuiSong(track());
            const prefetched = await resolvePrefetchAudioUrl(song, 'standard', new AbortController().signal);
            expect(prefetched?.audioUrl).toBe('https://audio.test/guest-preview');
            updatePrefetchedAudioUrl(song, prefetched!.audioUrl, 'standard');
            expect(omni.isPreviewAudioSource(prefetched!.audioUrl)).toBe(true);
            usePlaybackStore.setState({ currentSong: song, audioSrc: 'https://audio.test/current-playing' });

            // 当前平台不切换：登录会话确认后，controller 只走这个 refresh('sign-in') 端口。
            await expect(omni.checkLogin('qishui', 'fixture-qr-key')).resolves.toMatchObject({ state: 'confirmed' });
            await expect(readProviderAccount('qishui', 'sign-in')).resolves.toBe(true);
            expect(useOnlineProviderAccountStore.getState().accounts.qishui.user?.id).toBe('fixture-user');
            expect(usePlaybackStore.getState()).toMatchObject({ currentSong: song, audioSrc: 'https://audio.test/current-playing' });
            const played = await loadOnlineSongAudioSource(song, 'standard', getPrefetchedData(song, 'standard'));
            expect(played).toMatchObject({ kind: 'ok', audioSrc: 'https://audio.test/account-source', preview: signedInPreview });
        });

    it.each(['cancel', 'failed', 'switch', 'start', 'sync'] as const)('保留非成功登录路径的现有预取（%s）', async reason => {
        const request = createBridge();
        const song = normalizeQishuiSong(track());
        updatePrefetchedAudioUrl(song, 'https://audio.test/guest-preview', 'standard');
        if (reason === 'cancel') await omni.cancelLogin('qishui', 'fixture-qr-key');
        else if (reason === 'failed') {
            request.mockResolvedValueOnce({ ok: false, error: { code: 'network', message: '测试账号暂不可读' } });
            await expect(readProviderAccount('qishui', 'sign-in')).resolves.toBe(false);
        } else if (reason === 'switch') await readProviderAccount('qishui', 'switch');
        else await omni.readAccount('qishui', reason);
        expect(getPrefetchedData(song, 'standard')?.audioUrl).toBe('https://audio.test/guest-preview');
    });

    it('登录前已取得试听地址的预取不会在歌词迟到后写回旧地址', async () => {
        createBridge();
        let idle!: () => Promise<void>;
        vi.stubGlobal('requestIdleCallback', (callback: () => Promise<void>) => { idle = callback; return 1; });
        let finishLyrics!: (lyrics: LyricData) => void;
        let beganLyrics!: () => void;
        const waitingForLyrics = new Promise<void>(resolve => { beganLyrics = resolve; });
        cache.readLyrics.mockImplementationOnce(() => new Promise(resolve => { finishLyrics = resolve; beganLyrics(); }));
        const song = normalizeQishuiSong(track());
        const current = normalizeQishuiSong(track('2'));
        await prefetchNearbySongs(current, [current, song], 'standard');
        const pending = idle();
        await waitingForLyrics;
        expect(omni.isPreviewAudioSource('https://audio.test/guest-preview')).toBe(true);

        await omni.checkLogin('qishui', 'fixture-qr-key');
        await expect(readProviderAccount('qishui', 'sign-in')).resolves.toBe(true);
        finishLyrics({ lines: [] });
        await pending;
        expect(getPrefetchedData(song, 'standard')).toBeNull();
    });
});
