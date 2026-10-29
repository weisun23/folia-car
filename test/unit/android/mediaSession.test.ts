import { afterEach, describe, expect, it, vi } from 'vitest';

// WebView 缺少浏览器媒体对象时，仍须接入实际原生媒体会话的动作与元数据契约。
const fixture = vi.hoisted(() => ({ listener: (_event: { action: string }) => {}, metadata: vi.fn() }));
vi.mock('../../../src/android/nativeBridge', () => ({ isAndroidCar: () => true, FoliaCar: {
    addListener: async (_name: string, listener: typeof fixture.listener) => { fixture.listener = listener; return { remove: async () => {} }; },
    setMetadata: fixture.metadata,
} }));
vi.mock('../../../src/stores/usePlaybackStore', () => ({ usePlaybackStore: { getState: () => ({ currentSong: null }) } }));
vi.mock('../../../src/stores/useAudioSettingsStore', () => ({ useAudioSettingsStore: {} }));
vi.mock('../../../src/services/onlineMusic/omni', () => ({ omni: {} }));
vi.mock('../../../src/services/db', () => ({ getLocalSong: vi.fn() }));
vi.mock('../../../src/services/navidromeService', () => ({ getNavidromeConfig: vi.fn(), navidromeApi: {} }));
vi.mock('../../../src/android/cache', () => ({ nativeSongCacheKey: vi.fn(), resolveNativeAudioSource: vi.fn(), rememberNativePlayback: vi.fn(), getAndroidCachedSongSource: vi.fn() }));

import { installAndroidMediaSession } from '../../../src/android/playbackBridge';

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe('Android WebView 媒体会话接入', () => {
    it.each([false, true])('浏览器媒体会话存在=%s，原生动作与元数据均可用', async existing => {
        vi.stubGlobal('navigator', existing ? { mediaSession: {} } : {});
        vi.stubGlobal('MediaMetadata', undefined);
        vi.stubGlobal('document', { addEventListener: vi.fn() });
        fixture.metadata.mockResolvedValue(undefined);

        await installAndroidMediaSession();
        const handler = vi.fn();
        navigator.mediaSession.setActionHandler('play', handler);
        fixture.listener({ action: 'play' });
        expect(handler).toHaveBeenCalledWith({ action: 'play' });
        navigator.mediaSession.setActionHandler('play', null);
        fixture.listener({ action: 'play' });
        expect(handler).toHaveBeenCalledTimes(1);

        const metadata = new MediaMetadata({ title: '测试歌曲', artist: '测试歌手', album: '测试专辑' });
        expect(metadata.artwork).toEqual([]);
        navigator.mediaSession.metadata = metadata;
        expect(fixture.metadata).toHaveBeenCalledWith({ title: '测试歌曲', artist: '测试歌手', album: '测试专辑', artwork: undefined });
        expect(navigator.mediaSession.metadata).toBe(metadata);
        expect(() => navigator.mediaSession.setPositionState({ duration: 8, position: 2 })).not.toThrow();
        navigator.mediaSession.playbackState = 'playing';
        expect(navigator.mediaSession.playbackState).toBe('playing');
    });
});
