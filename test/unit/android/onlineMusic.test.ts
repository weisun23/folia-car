import { beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ request: vi.fn(), isNativePlatform: vi.fn(() => true), getPlatform: vi.fn(() => 'android') }));
vi.mock('@capacitor/core', () => ({ Capacitor: native }));
vi.mock('../../../src/android/nativeBridge', () => ({ FoliaCar: { rawMusicRequest: native.request } }));
import { androidFetch, isAndroidMusicRuntime } from '../../../src/android/online/nativeHttp';

// 只验证原生传输边界，不把替身响应视为音乐平台登录实测。
describe('Android 音乐原生 HTTP', () => {
    beforeEach(() => { vi.clearAllMocks(); native.isNativePlatform.mockReturnValue(true); native.getPlatform.mockReturnValue('android'); });
    it('只在 Android 原生容器启用', () => {
        expect(isAndroidMusicRuntime()).toBe(true);
        native.getPlatform.mockReturnValue('web');
        expect(isAndroidMusicRuntime()).toBe(false);
    });
    it('正文和 Cookie 经原生 HTTP 发送且保留状态和响应头', async () => {
        native.request.mockResolvedValue({ status: 403, data: btoa(JSON.stringify({ code: 301 })), headers: { 'Set-Cookie': 'token=value; Path=/; HttpOnly' }, url: 'https://music.163.com/api/test' });
        const response = await androidFetch('https://music.163.com/api/test?a=1', { method: 'POST', headers: { Cookie: 'MUSIC_U=secret', 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'id=42' });
        expect(native.request.mock.calls[0][0]).toMatchObject({ url: 'https://music.163.com/api/test?a=1', method: 'POST', data: btoa('id=42'), dataType: 'file', headers: { cookie: 'MUSIC_U=secret' } });
        expect(response.status).toBe(403);
        expect(await response.json()).toEqual({ code: 301 });
        expect(response.headers.get('set-cookie')).toContain('token=value');
    });
    it('不把音乐凭据交给任意主机或本机服务器', async () => {
        await expect(androidFetch('https://example.com/api?cookie=secret')).rejects.toThrow('不支持的音乐接口主机');
        await expect(androidFetch('http://127.0.0.1:3000/search')).rejects.toThrow('不支持的音乐接口主机');
        expect(native.request).not.toHaveBeenCalled();
    });
    it('arraybuffer 二进制正文必须先解码 base64', async () => {
        native.request.mockResolvedValue({ status: 200, data: btoa(JSON.stringify({ code: 200, data: '歌词' }).replace('歌词', 'lyric')), headers: { 'Content-Type': 'application/octet-stream' } });
        const response = await androidFetch('https://music.163.com/api/lyric');
        expect(await response.json()).toEqual({ code: 200, data: 'lyric' });
    });
    it('二进制请求经原生 file 编码保持逐字节一致', async () => {
        native.request.mockResolvedValue({ status: 200, data: btoa(JSON.stringify({ code: 200 })), headers: { 'Content-Type': 'application/json' } });
        await androidFetch('https://interface3.music.163.com/neapi/test', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: new Uint8Array([0, 128, 255]) });
        expect(native.request.mock.calls[0][0]).toMatchObject({ data: 'AID/', dataType: 'file' });
    });
    it('JSON响应头也不能破坏xeapi密文字节，重复Cookie保持独立', async () => {
        const cookies = ['MUSIC_U=value==; Expires=Thu, 29 Oct 2026 00:00:00 GMT; Path=/', '__csrf=second; Path=/'];
        native.request.mockResolvedValue({ status: 200, data: '/wCA', headers: { 'Content-Type': 'application/json', 'Set-Cookie': cookies } });
        const response = await androidFetch('https://interface3.music.163.com/xeapi/test');
        expect(Array.from(new Uint8Array(await response.arrayBuffer()))).toEqual([255, 0, 128]);
        expect(response.headers.getSetCookie()).toEqual(cookies);
    });
    it('保留原生网络错误且不伪造成功正文', async () => {
        const failure = new Error('offline'); native.request.mockRejectedValue(failure);
        await expect(androidFetch('https://u.y.qq.com/cgi-bin/musicu.fcg')).rejects.toBe(failure);
    });
    it('已经取消的请求不会发送凭据', async () => {
        const controller = new AbortController(); controller.abort();
        await expect(androidFetch('https://gateway.kugou.com/v1/test', { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
        expect(native.request).not.toHaveBeenCalled();
    });
});

const apis = vi.hoisted(() => ({ requestNetease: vi.fn(), requestKugou: vi.fn(), requestQq: vi.fn() }));
vi.mock('virtual:android-music-apis', () => apis);
import { requestAndroidNetease } from '../../../src/android/online/netease/requests';
import { requestAndroidKugou } from '../../../src/android/online/kugou/requests';
import { requestAndroidQq } from '../../../src/android/online/qq/requests';
const storage = new Map<string, string>();

describe('Android 官方音乐模块路由', () => {
    beforeEach(() => {
        vi.clearAllMocks(); storage.clear();
        vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) });
    });
    it('网易参数解码和登录 Cookie 只交给本机官方模块', async () => {
        storage.set('online_provider:netease:cookie', 'MUSIC_U=private');
        apis.requestNetease.mockResolvedValue({ status: 200, body: { code: 200, result: { songs: [{ id: 42 }] } }, cookie: [] });
        const response = await requestAndroidNetease('/cloudsearch?keywords=%E4%B8%AD%E6%96%87&limit=10');
        expect(apis.requestNetease).toHaveBeenCalledWith('/cloudsearch', { keywords: '中文', limit: '10', cookie: 'MUSIC_U=private' });
        expect(await response.json()).toMatchObject({ result: { songs: [{ id: 42 }] } });
    });
    it('网易原始拒绝仍带真实 HTTP 状态', async () => {
        apis.requestNetease.mockRejectedValue({ status: 403, body: { code: 301, message: '需要登录' } });
        const response = await requestAndroidNetease('/user/playlist?uid=7');
        expect(response.status).toBe(403);
        expect(await response.json()).toEqual({ code: 301, message: '需要登录' });
    });
    it('网易扫码确认保留 cookie 值里的等号且不会保存 Path 等属性', async () => {
        apis.requestNetease.mockResolvedValue({ status: 200, body: { code: 803 }, cookie: ['MUSIC_U=abc==; Path=/; HttpOnly', '__csrf=csrf; Domain=music.163.com'] });
        const response = await requestAndroidNetease('/login/qr/check?key=qr-key');
        expect((await response.json()).cookie).toBe('MUSIC_U=abc==; __csrf=csrf');
        expect(storage.get('online_provider:netease:cookie')).toBe('MUSIC_U=abc==; __csrf=csrf');
    });
    it('酷狗上传持久身份并保留真正的鉴权失败', async () => {
        storage.set('online_provider:kugou:token', 'private'); storage.set('online_provider:kugou:userid', '7'); storage.set('online_provider:kugou:dfid', 'device');
        apis.requestKugou.mockRejectedValue({ status: 502, body: { error_code: 152 } });
        await expect(requestAndroidKugou('user_playlist', { page: 2 })).rejects.toMatchObject({ code: 'auth-required', providerId: 'kugou' });
        expect(apis.requestKugou).toHaveBeenCalledWith('user_playlist', { page: 2, cookie: 'token=private; userid=7; dfid=device' });
        expect(storage.get('online_provider:kugou:token')).toBe('private');
    });
    it('酷狗失效设备只注册一次并带新 dfid 重试，不删除登录 token', async () => {
        storage.set('online_provider:kugou:token', 'private'); storage.set('online_provider:kugou:dfid', 'expired');
        apis.requestKugou.mockRejectedValueOnce({ status: 502, body: { error_code: 20028 } }).mockResolvedValueOnce({ status: 200, body: { status: 1, data: { dfid: 'renewed' } }, cookie: ['dfid=renewed'] }).mockResolvedValueOnce({ status: 200, body: { data: { lists: [{ name: '真实结构' }] } }, cookie: [] });
        await expect(requestAndroidKugou('user_playlist', {})).resolves.toEqual({ data: { lists: [{ name: '真实结构' }] } });
        expect(apis.requestKugou.mock.calls.map(call => call[0])).toEqual(['user_playlist', 'register_dev', 'user_playlist']);
        expect(apis.requestKugou.mock.calls[2][1].cookie).toContain('dfid=renewed');
        expect(storage.get('online_provider:kugou:token')).toBe('private');
    });
    it('QQ密钥跨请求复用、写入正文保留，处理器不连接本地服务器', async () => {
        apis.requestQq.mockImplementation(async () => Response.json({ code: 200 }));
        await requestAndroidQq('/user/song/like', new URLSearchParams(), { method: 'POST', headers: { 'X-QQ-Session': 'sealed', 'Content-Type': 'application/json' }, body: JSON.stringify({ songId: 42, like: true }) });
        const first = apis.requestQq.mock.calls[0];
        expect(first[0].url).toBe('https://folia-android.invalid/user/song/like?');
        expect(first[0].headers.get('X-QQ-Session')).toBe('sealed');
        expect(await first[0].json()).toEqual({ songId: 42, like: true });
        await requestAndroidQq('/login/status', new URLSearchParams(), {});
        expect(apis.requestQq.mock.calls[1][1].QQ_SESSION_SECRET).toBe(first[1].QQ_SESSION_SECRET);
        expect(first[1].QQ_SESSION_SECRET).toHaveLength(64);
    });
    it('畸形路由在交给官方模块前拒绝', async () => {
        await expect(requestAndroidQq('/../login/status', new URLSearchParams(), {})).rejects.toThrow('不支持的 QQ');
        expect(apis.requestQq).not.toHaveBeenCalled();
    });
});

// 与 Node 原生实现对照验证协议加密适配，避免只测试替身响应。
import * as nodeCrypto from 'node:crypto';
import * as protocolCrypto from '../../../src/android/online/netease/nodeCrypto';
describe('Android 官方协议同步加密兼容', () => {
    it.each(['aes-128-ecb', 'aes-256-ecb', 'aes-128-gcm', 'chacha20-poly1305'])('%s 与 Node 原生产物一致且可解密', algorithm => {
        const key = Buffer.alloc(algorithm === 'aes-128-ecb' || algorithm === 'aes-128-gcm' ? 16 : 32, 7);
        const iv = algorithm.endsWith('ecb') ? Buffer.alloc(0) : Buffer.alloc(12, 3);
        const data = Buffer.from('官方协议中文 payload');
        const original = nodeCrypto.createCipheriv(algorithm, key, iv);
        const adapted = protocolCrypto.createCipheriv(algorithm, key, iv);
        const encrypted = Buffer.concat([adapted.update(data), adapted.final()]);
        expect(encrypted).toEqual(Buffer.concat([original.update(data), original.final()]));
        if (!algorithm.endsWith('ecb')) expect(Buffer.from(adapted.getAuthTag())).toEqual((original as nodeCrypto.CipherGCM).getAuthTag());
        const decipher = protocolCrypto.createDecipheriv(algorithm, key, iv);
        if (!algorithm.endsWith('ecb')) decipher.setAuthTag(adapted.getAuthTag());
        expect(Buffer.concat([decipher.update(encrypted), decipher.final()])).toEqual(data);
    });
    it('X25519 共享密钥与 Node 原生实现一致', () => {
        const peer = nodeCrypto.generateKeyPairSync('x25519');
        const pair = protocolCrypto.generateKeyPairSync('x25519');
        const actual = protocolCrypto.diffieHellman({ privateKey: pair.privateKey, publicKey: protocolCrypto.createPublicKey({ key: peer.publicKey.export({ type: 'spki', format: 'der' }), type: 'spki' }) });
        const expected = nodeCrypto.diffieHellman({ privateKey: peer.privateKey, publicKey: nodeCrypto.createPublicKey({ key: pair.publicKey.export(), type: 'spki', format: 'der' }) });
        expect(Buffer.from(actual)).toEqual(expected);
    });
    it('HMAC 和客户端签名 hash 与官方 Node 接口兼容', () => {
        expect(protocolCrypto.createHmac('sha256', 'key').update('中文').digest('base64')).toBe(nodeCrypto.createHmac('sha256', 'key').update('中文').digest('base64'));
        expect(protocolCrypto.createHash('sha256').update('中文').digest('hex')).toBe(nodeCrypto.createHash('sha256').update('中文').digest('hex'));
    });
});

import { Buffer as protocolBuffer } from '../../../src/android/online/bundleGlobals';
describe('Android 协议 Buffer 兼容', () => {
    it('支持 xeapi 所需的 base64url 编码及解码', () => {
        const value = protocolBuffer.from([255, 254, 253, 0]);
        expect(value.toString('base64url')).toBe('__79AA');
        expect(protocolBuffer.from('__79AA', 'base64url')).toEqual(value);
    });
});
