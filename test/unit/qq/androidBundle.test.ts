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
const fixtureToken = async (): Promise<string> => createSealedSessionResolver({ secrets: { current: secret } }).issue({ credential: { musicid: 10001, musickey: 'fixture-key', loginType: 1, nickname: '协议用户' }, expiresAt: Date.now() + 86400000 });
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
    it('播放上游拒绝凭据时仍回 401，不伪造空播放成功', async () => {
        vi.stubGlobal('__qqNativeFixture', nativeFetch);
        nativeFetch.mockImplementation(async () => rpcResponse({}, 1000));
        const response = await requestQq(new Request('https://folia-android.invalid/getMusicPlay/fixture-song', { headers: { 'X-QQ-Session': await fixtureToken() } }), { QQ_SESSION_SECRET: secret });
        expect(response.status).toBe(401);
        expect(await response.json()).toMatchObject({ code: 401 });
    });
});
