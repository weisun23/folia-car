import { beforeEach, describe, expect, it, vi } from 'vitest';

// Android 只读取匿名公开目录；控制URI从不表示可下载音频。
const mocks = vi.hoisted(() => ({ create: vi.fn(), search: vi.fn(), execute: vi.fn(), fetch: vi.fn(), platform: { shim: { eval: vi.fn() } } }));
vi.mock('youtubei.js/web', () => ({
    Innertube: { create: mocks.create }, Platform: mocks.platform, Parser: { setParserErrorHandler: vi.fn() },
    YTNodes: { PlaylistPanelVideo: class {}, MusicPlaylistShelf: class {} },
}));
vi.mock('@/android/online/nativeHttp', () => ({ androidFetch: mocks.fetch, isAndroidMusicRuntime: () => true }));

beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    mocks.create.mockResolvedValue({ music: { search: mocks.search }, actions: { execute: mocks.execute } });
});

describe('Android YouTube官方前台模式', () => {
    it('只签发严格视频ID控制URI，不请求播放器脚本或独立音频', async () => {
        const { requestAndroidYtm } = await import('@/android/online/ytm/protocol');
        expect(await requestAndroidYtm('audio', { id: 'dQw4w9WgXcQ' })).toMatchObject({
            ok: true, data: { url: 'folia-youtube://watch/dQw4w9WgXcQ', route: 'official-foreground', level: 'standard' },
        });
        expect(await requestAndroidYtm('audio', { id: 'dQw4w9WgXcQ?x=1' })).toMatchObject({ ok: false, error: { code: 'invalid-response' } });
        expect(mocks.create).not.toHaveBeenCalled();
        expect(mocks.fetch).not.toHaveBeenCalled();
    });

    it('匿名搜索复用现有歌曲归一化，禁下载或执行远程player脚本', async () => {
        mocks.search.mockResolvedValue({ contents: [{ type: 'MusicShelf', contents: [{ id: 'dQw4w9WgXcQ', title: '公开歌曲',
            artists: [{ channel_id: 'UC_public', name: '歌手' }], duration: { seconds: 212 }, thumbnails: [{ url: 'https://i.ytimg.com/cover.jpg', width: 544 }] }], continuation: 'page-2' }] });
        const { requestAndroidYtm } = await import('@/android/online/ytm/protocol');
        expect(await requestAndroidYtm('search_songs', { query: '公开歌曲' })).toMatchObject({ ok: true, data: {
            items: [{ id: 'dQw4w9WgXcQ', name: '公开歌曲', durationMs: 212000, artists: [{ id: 'UC_public', name: '歌手' }] }], continuation: 'page-2',
        } });
        const options = mocks.create.mock.calls[0][0];
        expect(options).toMatchObject({ retrieve_player: false, generate_session_locally: true, enable_session_cache: false, retrieve_innertube_config: false });
        expect(options.cookie).toBeUndefined();
        await expect(options.fetch('https://www.youtube.com/s/player/remote.js')).rejects.toThrow();
        await expect(mocks.platform.shim.eval({ output: 'remote()' })).rejects.toThrow();
    });

    it.each([
        ['search_albums', 'album', 'MPREb_album', 'MPREb_album'],
        ['search_playlists', 'playlist', 'VLPLlist', 'PLlist'],
    ] as const)('匿名分类检索 %s 归一化目录编号并保留续页', async (operation, type, id, expectedId) => {
        const row = { type: 'MusicResponsiveListItem', item_type: type, id, title: '公开集合' };
        mocks.search.mockResolvedValue({ contents: [{ type: 'MusicShelf', contents: [row], continuation: 'page-2' }] });
        const { requestAndroidYtm } = await import('@/android/online/ytm/protocol');
        expect(await requestAndroidYtm(operation, { query: '公开集合' })).toMatchObject({
            ok: true, data: { items: [{ id: expectedId, type, name: '公开集合' }], continuation: 'page-2' },
        });
        expect(mocks.search).toHaveBeenCalledWith('公开集合', { type });
        mocks.execute.mockResolvedValue({ continuation_contents: { contents: [row] } });
        expect(await requestAndroidYtm(operation, { continuation: 'page-2' })).toMatchObject({
            ok: true, data: { items: [{ id: expectedId, type }] },
        });
        expect(mocks.execute).toHaveBeenCalledWith('/search', { continuation: 'page-2', client: 'YTMUSIC', parse: true });
    });

    it('登录状态始终未登录，私人库及Google扫码不伪造成功', async () => {
        const { requestAndroidYtm } = await import('@/android/online/ytm/protocol');
        expect(await requestAndroidYtm('login_status')).toEqual({ ok: true, data: null });
        for (const operation of ['web_login_start', 'user_playlists', 'user_albums', 'playlist_edit', 'song_like']) {
            expect(await requestAndroidYtm(operation as never)).toMatchObject({ ok: false, error: { code: 'unsupported' } });
        }
        expect(mocks.create).not.toHaveBeenCalled();
    });

    it('公开fetch强制匿名，并精确拒绝伪装主机及授权头', async () => {
        mocks.search.mockResolvedValue({ contents: [] });
        const { requestAndroidYtm } = await import('@/android/online/ytm/protocol');
        await requestAndroidYtm('search_songs', { query: 'own probe' });
        const fetch = mocks.create.mock.calls[0][0].fetch;
        mocks.fetch.mockResolvedValue(new Response('{}'));
        await fetch('https://music.youtube.com/youtubei/v1/search', { method: 'POST', headers: { Cookie: 'private', Authorization: 'private', 'Content-Type': 'application/json' }, body: '{}' });
        const init = mocks.fetch.mock.calls[0][1];
        expect(init.credentials).toBe('omit');
        expect(new Headers(init.headers).get('cookie')).toBeNull();
        expect(new Headers(init.headers).get('authorization')).toBeNull();
        await expect(fetch('https://music.youtube.com.evil.test/youtubei/v1/search')).rejects.toThrow();
    });
});
