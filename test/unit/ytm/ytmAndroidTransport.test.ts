import { beforeEach, describe, expect, it, vi } from 'vitest';

// Android 的公开目录和前台视频能力不能继承桌面账号、音频质量或缓存声明。
const mocks = vi.hoisted(() => ({ android: true, request: vi.fn(), desktop: vi.fn() }));
vi.mock('@/android/online/nativeHttp', () => ({ isAndroidMusicRuntime: () => mocks.android }));
vi.mock('@/android/online/ytm/protocol', () => ({ requestAndroidYtm: mocks.request }));

beforeEach(() => {
    vi.resetModules(); vi.clearAllMocks(); mocks.android = true;
    vi.stubGlobal('window', { electron: { ytmRequest: mocks.desktop } });
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() });
});

describe('Android YouTube transport及能力', () => {
    it('Android优先走匿名目录入口，控制URI原样交给官方前台backend', async () => {
        const { getYtmTransportAvailability, requestYtm } = await import('@/services/onlineMusic/ytm/ytmTransport');
        mocks.request.mockResolvedValue({ ok: true, data: { url: 'folia-youtube://watch/dQw4w9WgXcQ' } });
        expect(getYtmTransportAvailability()).toEqual({ configured: true });
        expect(await requestYtm('audio', { id: 'dQw4w9WgXcQ' })).toEqual({ url: 'folia-youtube://watch/dQw4w9WgXcQ' });
        expect(mocks.desktop).not.toHaveBeenCalled();
    });

    it('只声明公开目录和前台播放，桌面完整能力保持原状', async () => {
        const { ytmProvider } = await import('@/services/onlineMusic/ytm/ytmProvider');
        expect(ytmProvider.capabilities).toMatchObject({ search: true, playback: true, playlists: true, albums: true, artists: true,
            auth: false, userLibrary: false, userAlbums: false, mutations: false, likes: false, recommendations: false, explore: false });
        expect(ytmProvider.playback?.audioQualityLevels).toEqual(['standard']);
        mocks.android = false;
        expect(ytmProvider.capabilities).toMatchObject({ auth: true, userLibrary: true, mutations: true });
    });
});
