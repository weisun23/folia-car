import path from 'node:path';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { compileAndroidMusicApis } from '../../../dev/android/buildMusicApi.mjs';

// 直接执行 APK 使用的官方协议产物，网络替身只替换原生 HTTP 边界，不伪造登录成功。
let requestQq: (request: Request, env?: Record<string, string>) => Promise<Response>;
const nativeFetch = vi.fn();
const require = createRequire(import.meta.url);
const { createSealedSessionResolver } = require(path.resolve('node_modules/@yakult-green-tea/qq-music-api/dist/src/serverless/sealedResolver.js'));
const secret = 'fixture-android-installation-secret';
/** 使用原包封存虚构凭据，只验证 SDK 契约，不触及个人登录材料。 */
const fixtureToken = async (expiresAt = Date.now() + 86400000, credential: Record<string, unknown> = {}): Promise<string> => createSealedSessionResolver({ secrets: { current: secret } }).issue({ credential: { musicid: 10001, musickey: 'fixture-key', loginType: 1, nickname: '协议用户', ...credential }, expiresAt });
const rpcResponse = (data: object, code = 0) => new Response(JSON.stringify({ code: 0, req_0: { code, data } }));
beforeAll(async () => {
    const source = await compileAndroidMusicApis();
    const result = await build({ stdin: { contents: source, resolveDir: path.resolve('.') }, bundle: true, write: false, format: 'cjs', platform: 'browser', plugins: [{ name: 'fixture-native-http', setup(builder) {
        builder.onResolve({ filter: /^virtual:android-music-http$/ }, () => ({ path: 'native-http', namespace: 'fixture' }));
        builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: 'export const androidFetch = (...args) => globalThis.__qqNativeFixture(...args);', loader: 'js' }));
    } }] });
    const module = { exports: {} };
    new Function('module', 'exports', result.outputFiles[0].text)(module, module.exports);
    requestQq = (module.exports as { requestQq: typeof requestQq }).requestQq;
});
afterEach(() => { nativeFetch.mockReset(); vi.unstubAllGlobals(); });

describe('Android QQ 官方协议构建', () => {
    it('新增相关歌单路由严格要求会话，并将数字歌曲id交给原生协议', async () => {
        vi.stubGlobal('__qqNativeFixture', nativeFetch);
        const missing = await requestQq(new Request('https://folia-android.invalid/song/related-playlists?id=123'), { QQ_SESSION_SECRET: secret });
        expect(missing.status).toBe(401);
        expect(nativeFetch).not.toHaveBeenCalled();
        nativeFetch.mockImplementation(async (_url: string, init: RequestInit) => {
            const rpc = JSON.parse(String(init.body));
            expect(rpc.req_0.module).toBe('music.recommend.TrackRelationServer');
            expect(rpc.req_0.method).toBe('GetRelatedPlaylist');
            expect(rpc.req_0.param).toEqual({ songid: 123, vecPlaylist: [] });
            return rpcResponse({ vecPlaylistNew: [{ playlists: [{ tid: 456, title: '收录示例歌曲', cover: 'https://img.example.test/456.jpg', songNum: 12, playCnt: '20', creator: '歌单作者' }] }] });
        });
        const response = await requestQq(new Request('https://folia-android.invalid/song/related-playlists?id=123', { headers: { 'X-QQ-Session': await fixtureToken() } }), { QQ_SESSION_SECRET: secret });
        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({ playlists: [{ tid: 456, title: '收录示例歌曲', picurl: 'https://img.example.test/456.jpg', songnum: 12, creator: { nick: '歌单作者' } }] });
        expect(nativeFetch).toHaveBeenCalledTimes(1);
    });

    it('探索推荐歌单仍用匿名原生路由，返回真实SDK归一化结构', async () => {
        vi.stubGlobal('__qqNativeFixture', nativeFetch);
        nativeFetch.mockImplementation(async (_url: string, init: RequestInit) => {
            const rpc = JSON.parse(String(init.body));
            expect(rpc.req_0.method).toBe('GetRecommendFeed');
            expect(rpc.req_0.param.Size).toBe(60);
            return rpcResponse({ List: [{ Playlist: { basic: { tid: 789, title: '推荐歌单', cover: { default_url: 'https://img.example.test/789.jpg' } } } }], HasMore: true });
        });
        const response = await requestQq(new Request('https://folia-android.invalid/recommend/playlists?limit=60'), { QQ_SESSION_SECRET: secret });
        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({ playlists: [{ tid: 789, title: '推荐歌单' }], more: true });
        expect(nativeFetch).toHaveBeenCalledTimes(1);
    });

    it.each([0, 1])('匿名歌单返回 0/4000 后只接收 SDK 核实公开的同一张歌单（dir_show=%i）', async dir_show => {
        vi.stubGlobal('__qqNativeFixture', nativeFetch);
        nativeFetch.mockResolvedValueOnce(Response.json({ code: 0, subcode: 4000 })).mockResolvedValueOnce(rpcResponse({
            dirinfo: { id: 8322594955, dir_show, title: '示例歌单', songnum: 1 },
            songlist: [{ mid: 'fixtureSong', title: '示例歌曲' }],
        }));
        const request = new Request('https://folia-android.invalid/getSongListDetail/8322594955');
        const response = await requestQq(request, { QQ_SESSION_SECRET: secret });

        expect(response.status).toBe(200);
        if (dir_show) {
            expect(await response.json()).toMatchObject({ response: { code: 0, cdlist: [{ songlist: [{ mid: 'fixtureSong' }] }] } });
        } else {
            expect(await response.json()).toMatchObject({ response: { code: 0, subcode: 4000 } });
        }
        expect(nativeFetch).toHaveBeenCalledTimes(2);
        expect(new URL(nativeFetch.mock.calls[0][0]).searchParams.get('disstid')).toBe('8322594955');
        const rpc = JSON.parse(nativeFetch.mock.calls[1][1].body);
        expect(rpc.req_0).toMatchObject({ method: 'uniform_get_Dissinfo', param: { disstid: 8322594955, song_begin: 0 } });
    });

    it('匿名榜单、热歌与刷歌路由都通过原生 HTTP，不依赖扫码或账号', async () => {
        const browserFetch = vi.fn();
        vi.stubGlobal('fetch', browserFetch);
        vi.stubGlobal('__qqNativeFixture', nativeFetch);
        nativeFetch.mockImplementation(async (_url: string, init: RequestInit) => {
            const rpc = JSON.parse(String(init.body));
            const method = rpc.req_0.method;
            if (method === 'GetAll') return rpcResponse({ group: [{ groupId: 1, groupName: '榜单', toplist: [{ topId: 26, title: '热歌榜', totalNum: 300 }] }] });
            if (method === 'GetDetail') return rpcResponse({ data: { topId: 26, title: '热歌榜', totalNum: 300 }, songInfoList: [{ mid: 'fixture-hot', name: '示例热歌' }] });
            expect(method).toBe('GetRadarSong');
            return rpcResponse({ VecSongs: [{ Track: { mid: 'fixture-radar', name: '示例推荐' } }], HasMore: true });
        });

        const cases = [
            ['/recommend/toplists', { groups: [{ toplists: [{ id: 26, title: '热歌榜' }] }] }],
            ['/recommend/toplist?id=26&limit=1', { songs: [{ mid: 'fixture-hot' }], total: 300, more: true }],
            ['/recommend/radar?page=1', { songs: [{ mid: 'fixture-radar' }], more: true }],
        ] as const;
        for (const [route, expected] of cases) {
            const response = await requestQq(new Request(`https://folia-android.invalid${route}`), { QQ_SESSION_SECRET: secret });
            expect(response.status).toBe(200);
            expect(await response.json()).toMatchObject(expected);
        }
        expect(browserFetch).not.toHaveBeenCalled();
        expect(nativeFetch).toHaveBeenCalledTimes(3);
    });

    it('封存会话到期后 refresh 不会复活凭据，也不向 QQ 发送过期票据', async () => {
        vi.stubGlobal('__qqNativeFixture', nativeFetch);
        const token = await fixtureToken(Date.now() - 1000, { refresh_key: 'fixture-refresh' });
        const response = await requestQq(new Request('https://folia-android.invalid/login/refresh', { method: 'POST', headers: { 'X-QQ-Session': token } }), { QQ_SESSION_SECRET: secret });

        expect(response.status).toBe(401);
        expect(nativeFetch).not.toHaveBeenCalled();
    });

    it('有效封存会话在最后六小时通过 SDK 静默续期，并返回新的有限期 token', async () => {
        vi.stubGlobal('__qqNativeFixture', nativeFetch);
        nativeFetch.mockImplementation(async (_url: string, init: RequestInit) => {
            const rpc = JSON.parse(String(init.body));
            expect(rpc.req_0).toMatchObject({ module: 'music.login.LoginServer', method: 'Login', param: { refresh_key: 'fixture-refresh', loginMode: 2 } });
            return rpcResponse({ musicid: 10001, musickey: 'fixture-renewed-key', musickeyCreateTime: Math.floor(Date.now() / 1000), keyExpiresIn: 259200, refresh_key: 'fixture-renewed-refresh' });
        });
        const expiresAt = Date.now() + 3600000;
        const token = await fixtureToken(expiresAt, { refresh_key: 'fixture-refresh' });
        const response = await requestQq(new Request('https://folia-android.invalid/login/refresh', { method: 'POST', headers: { 'X-QQ-Session': token } }), { QQ_SESSION_SECRET: secret });
        const body = await response.json();

        expect(response.status).toBe(200);
        expect(body.data.rotated).toBe(true);
        expect(body.data.token).not.toBe(token);
        expect(body.data.expiresAt).toBeGreaterThan(expiresAt);
        expect(body.data.expiresAt).toBeLessThanOrEqual(Date.now() + 259200000);
        expect(nativeFetch).toHaveBeenCalledTimes(1);
    });

    it.each([false, true])('搜索 RPC 的 fetch 函数引用也必须走原生 HTTP（登录态：%s）', async signedIn => {
        const browserFetch = vi.fn(async () => new Response('', { status: 403 }));
        vi.stubGlobal('fetch', browserFetch);
        vi.stubGlobal('__qqNativeFixture', nativeFetch);
        nativeFetch.mockResolvedValue(new Response(JSON.stringify({ code: 0, req_0: { code: 0, data: { body: { item_song: [{ mid: 'fixture-song', name: '协议测试' }] }, meta: { sum: 1, nextpage: 0 } } } })));
        const token = signedIn ? await fixtureToken() : '';
        const response = await requestQq(new Request('https://folia-android.invalid/search?keyword=fixture', { headers: token ? { 'X-QQ-Session': token } : {} }), { QQ_SESSION_SECRET: secret });
        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({ items: [{ mid: 'fixture-song' }] });
        expect(browserFetch).not.toHaveBeenCalled();
        expect(nativeFetch.mock.calls[0][0]).toBe('https://u.y.qq.com/cgi-bin/musicu.fcg');
        const headers = new Headers(nativeFetch.mock.calls[0][1].headers);
        expect(headers.get('cookie')).toContain(signedIn ? 'qm_keyst=fixture-key' : 'tmeLoginType=-1');
        expect(headers.get('user-agent')).toMatch(signedIn ? /^QQMusic 14090008\(android / : /^okhttp\/3\.14\.9$/);
    });
    it('封存会话跨请求读取账号，原生请求收到对应凭据和 QQ 客户端身份', async () => {
        vi.stubGlobal('__qqNativeFixture', nativeFetch);
        nativeFetch.mockImplementation(async () => rpcResponse({ info: { nick: '协议用户' } }));
        const token = await fixtureToken();
        for (let attempt = 0; attempt < 2; attempt++) {
            const response = await requestQq(new Request('https://folia-android.invalid/login/status', { headers: { 'X-QQ-Session': token } }), { QQ_SESSION_SECRET: secret });
            expect(await response.json()).toMatchObject({ code: 200, data: { profile: { musicid: '10001', info: { nick: '协议用户' } } } });
        }
        expect(nativeFetch).toHaveBeenCalledTimes(2);
        const headers = new Headers(nativeFetch.mock.calls[1][1].headers);
        expect(headers.get('cookie')).toContain('qm_keyst=fixture-key');
        expect(headers.get('user-agent')).toMatch(/^QQMusic 14090008\(android /);
    });
    it('登录态播放签发和 CDN Range 探测均走原生 HTTP，保留文件名与签名参数', async () => {
        const browserFetch = vi.fn();
        vi.stubGlobal('fetch', browserFetch);
        vi.stubGlobal('__qqNativeFixture', nativeFetch);
        nativeFetch.mockImplementation(async (url: string | URL, init: RequestInit) => {
            if (String(url).includes('/cgi-bin/musicu.fcg')) {
                const rpc = JSON.parse(String(init.body));
                expect(rpc.req_0).toMatchObject({ module: 'music.vkey.GetVkey', method: 'UrlGetVkey', param: { filename: ['M500fixture-songfixture-media.mp3'] } });
                return rpcResponse({ midurlinfo: [{ songmid: 'fixture-song', purl: 'M500fixture-songfixture-media.mp3?vkey=fixture-signature' }], sip: [] });
            }
            expect(String(url)).toContain('sjy6.stream.qqmusic.qq.com/M500fixture-songfixture-media.mp3?vkey=fixture-signature');
            expect(new Headers(init.headers).get('range')).toBe('bytes=0-262143');
            return new Response(new Uint8Array([1, 2, 3]), { status: 206 });
        });
        const response = await requestQq(new Request('https://folia-android.invalid/getMusicPlay/fixture-song?quality=128&mediaId=fixture-media', { headers: { 'X-QQ-Session': await fixtureToken() } }), { QQ_SESSION_SECRET: secret });
        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({ data: { playUrl: { 'fixture-song': { url: 'http://sjy6.stream.qqmusic.qq.com/M500fixture-songfixture-media.mp3?vkey=fixture-signature', error: false } } } });
        expect(browserFetch).not.toHaveBeenCalled();
        expect(nativeFetch).toHaveBeenCalledTimes(2);
    });
    it('下架曲只对有效会话查询替代版本，按当前账号可播结果返回候选', async () => {
        vi.stubGlobal('__qqNativeFixture', nativeFetch);
        const route = 'https://folia-android.invalid/song/replacement?mid=Original01';
        const anonymous = await requestQq(new Request(route), { QQ_SESSION_SECRET: secret });
        expect(anonymous.status).toBe(401);
        expect(nativeFetch).not.toHaveBeenCalled();

        const played: string[][] = [];
        nativeFetch.mockImplementation(async (_url: string, init: RequestInit) => {
            if (new Headers(init.headers).has('range')) return new Response(new Uint8Array([1, 2, 3]), { status: 206 });
            const { method, param } = JSON.parse(String(init.body)).req_0;
            if (method === 'get_song_detail_yqq') return rpcResponse({ track_info: { action: { switch: 141671807 } } });
            if (method === 'GetOtherVersionSongs') {
                return rpcResponse({ versionList: [{ mid: 'Original01' }, { mid: 'Version02', title: '示例歌曲', subtitle: '现场版' }] });
            }
            expect(method).toBe('UrlGetVkey');
            expect(new Headers(init.headers).get('cookie')).toContain('qm_keyst=fixture-key');
            played.push(param.songmid);
            const entry = param.songmid[0] === 'Original01'
                ? { songmid: 'Original01', purl: '', result: 104003, subcode: 1 }
                : { songmid: 'Version02', purl: 'M500Version02Version02.mp3?vkey=fixture-signature' };
            return rpcResponse({ midurlinfo: [entry], sip: [] });
        });
        const request = new Request(route, { headers: { 'X-QQ-Session': await fixtureToken() } });
        const response = await requestQq(request, { QQ_SESSION_SECRET: secret });
        expect(response.status).toBe(200);
        const body = await response.json();
        expect(body).toMatchObject({
            original: { mid: 'Original01', playable: false, hint: 'playback.maybe-taken-down' },
            song: { mid: 'Version02' }, label: '现场版',
        });
        // 3.3.9 在原曲受限时还会用同一会话复核一次，确认仍无链接后才检查候选。
        expect(played).toEqual([['Original01'], ['Original01'], ['Version02']]);
        expect(JSON.stringify(body)).not.toContain('fixture-signature');
    });

    it('播放上游拒绝凭据时仍回 401，不伪造空播放成功', async () => {
        vi.stubGlobal('__qqNativeFixture', nativeFetch);
        nativeFetch.mockImplementation(async () => rpcResponse({}, 1000));
        const response = await requestQq(new Request('https://folia-android.invalid/getMusicPlay/fixture-song', { headers: { 'X-QQ-Session': await fixtureToken() } }), { QQ_SESSION_SECRET: secret });
        expect(response.status).toBe(401);
        expect(await response.json()).toMatchObject({ code: 401 });
    });
});
