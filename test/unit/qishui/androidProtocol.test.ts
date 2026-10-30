import path from 'node:path';
import { createRequire } from 'node:module';
import { createPublicKey, verify } from 'node:crypto';
import { build } from 'esbuild';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createAndroidQishuiSessions } from '../../../src/android/online/qishui/qishuiProtocol';
import type { createAndroidQishuiProtocol as Factory } from '../../../src/android/online/qishui/qishuiProtocol';

// HTTP 替身只提供可重复的上游边界，操作、签名、校验及退出防竞态均运行锁定原包。
const require = createRequire(import.meta.url);
let factory: typeof Factory;
beforeAll(async () => {
    const result = await build({ entryPoints: [path.resolve('src/android/online/qishui/qishuiProtocol.ts')], bundle: true, write: false, platform: 'browser', format: 'cjs',
        inject: [path.resolve('src/android/online/qishui/bufferGlobals.js')], plugins: [{ name: 'scoped-qishui-crypto', setup(builder) {
            builder.onResolve({ filter: /^node:crypto$/ }, args => args.importer.includes('qishui-music-api') ? { path: path.resolve('src/android/online/qishui/nodeCrypto.js') } : undefined);
        } }] });
    const module = { exports: {} };
    new Function('module', 'exports', result.outputFiles[0].text)(module, module.exports);
    factory = (module.exports as { createAndroidQishuiProtocol: typeof Factory }).createAndroidQishuiProtocol;
});
const json = (value: object, headers?: Record<string, string>) => new Response(JSON.stringify(value), { headers });
const host = () => {
    let state: { deviceId: string | null; session: unknown; revision: number } = { deviceId: null, session: null, revision: 0 };
    let fail = false;
    const native = {
        readState: (_provider: string) => JSON.stringify(state),
        writeState: (_provider: string, raw: string) => {
            if (fail) return 'Secure storage unavailable';
            const next = JSON.parse(raw);
            if (next.revision !== state.revision + 1) return 'Session changed';
            state = next;
            return '';
        },
    };
    vi.stubGlobal('FoliaProtocolNative', native);
    return { native, read: () => state, fail: () => { fail = true; }, update: (session: unknown) => { state = { ...state, session, revision: state.revision + 1 }; } };
};
const session = (deviceId: string) => ({ version: 1 as const, deviceId, userId: 'fixture-user', user: { id: 'fixture-user', nickname: 'Listener', isVip: false }, ticket: 'fixture-ticket',
    guardKey: require('node:crypto').generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    guardCert: 'fixture-cert', guardTsSign: 'fixture-sign', accessCode: 'fixture-access', openId: 'fixture-open', expiresAt: Date.now() + 7200000 });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('汽水私有 Android 协议宿主', () => {
    it('首次同步保存稳定设备号，每次读取原生 revision，不复用旧账号', () => {
        const native = host();
        const sessions = createAndroidQishuiSessions();
        expect(sessions.deviceId).toMatch(/^\d{19}$/);
        expect(sessions.revision).toBe(1);
        expect(createAndroidQishuiSessions().deviceId).toBe(sessions.deviceId);
        const account = session(sessions.deviceId);
        sessions.set(account);
        expect(sessions.revision).toBe(2);
        expect(sessions.get()).toEqual(account);
        native.update(null);
        expect(sessions.revision).toBe(3);
        expect(sessions.get()).toBeNull();
        sessions.clear();
        expect(native.read()).toEqual({ deviceId: sessions.deviceId, session: null, revision: 4 });
    });
    it('加密保存失败时抛安全错误，绝不假装成功或缓存明文回退', () => {
        const native = host();
        const sessions = createAndroidQishuiSessions();
        native.fail();
        expect(() => sessions.set(session(sessions.deviceId))).toThrow('Qishui secure session could not be saved');
        expect(sessions.get()).toBeNull();
        expect(sessions.revision).toBe(1);
        expect(() => sessions.clear()).toThrow('Qishui secure session could not be saved');
        expect(sessions.lineage).toBe(1);
    });
    it('保留原包允许的空 openId，不额外收紧协议回包', () => {
        host();
        const sessions = createAndroidQishuiSessions();
        const account = { ...session(sessions.deviceId), openId: '' };
        sessions.set(account);
        expect(sessions.get()).toEqual(account);
    });
    it('账号代际只随身份切换和退出推进，同账号续期只推进 revision', () => {
        host();
        const sessions = createAndroidQishuiSessions();
        const account = session(sessions.deviceId);
        expect(sessions.lineage).toBe(0);
        sessions.set(account);
        expect(sessions.lineage).toBe(1);
        sessions.set({ ...account, ticket: 'fixture-refreshed-ticket' });
        expect(sessions.lineage).toBe(1);
        expect(sessions.revision).toBe(3);
        sessions.set({ ...account, userId: 'fixture-other-user', user: { ...account.user, id: 'fixture-other-user' } });
        expect(sessions.lineage).toBe(2);
        sessions.clear();
        sessions.clear();
        expect(sessions.lineage).toBe(4);
    });
    it('不可读状态不能泄露原始凭据，也不能无声重置', () => {
        vi.stubGlobal('FoliaProtocolNative', { readState: () => '{secret-ticket', writeState: vi.fn() });
        expect(() => createAndroidQishuiSessions()).toThrow('Qishui secure session could not be read');
    });
    it('真实包续期保存失败返回安全失败，原生会话和 revision 保持原值', async () => {
        const native = host();
        const sessions = createAndroidQishuiSessions();
        sessions.set(session(sessions.deviceId));
        native.fail();
        const api = factory((async () => json({ data: { my_info: { id: 'fixture-user', nickname: 'Listener' } } })) as typeof fetch);
        expect(await api.request('login_status')).toEqual({ ok: false, error: { code: 'invalid-response', message: 'Qishui operation failed' } });
        expect(native.read().revision).toBe(2);
        expect(native.read().session).not.toBeNull();
        expect(await api.request('logout')).toEqual({ ok: false, error: { code: 'invalid-response', message: 'Qishui operation failed' } });
        expect(native.read().session).not.toBeNull();
    });
    it('退出会取消尚未返回的要码请求，原包不留下可轮询二维码', async () => {
        const native = host();
        let finish!: (response: Response) => void;
        const fetcher = vi.fn(() => new Promise<Response>(resolve => { finish = resolve; }));
        const api = factory(fetcher as typeof fetch);
        const random = vi.spyOn(globalThis.crypto, 'getRandomValues');
        const pending = api.request('login_qr_key');
        await api.request('logout');
        finish(json({ data: { token: 'fixture-qr', qrcode: 'aW1hZ2U=' } }));
        expect(await pending).toMatchObject({ ok: false, error: { code: 'unavailable', message: 'Sign-in was cancelled' } });
        // 原包在 await 前捕获 generation，迟到响应在生成 key/pending 之前即被拒绝。
        expect(random).not.toHaveBeenCalled();
        const key = 'a'.repeat(32);
        expect(await api.request('login_qr_create', { key })).toMatchObject({ ok: false, error: { code: 'unavailable', message: 'QR session expired' } });
        expect(await api.request('login_qr_check', { key })).toEqual({ ok: true, data: { state: 'expired' } });
        expect(fetcher).toHaveBeenCalledTimes(1);
        expect(native.read().session).toBeNull();
    });
    it('真实包校验操作、未登录状态和匿名搜索，HTTP 不带浏览器 Cookie', async () => {
        host();
        const calls: Array<{ url: string; options?: RequestInit }> = [];
        const fetcher = vi.fn(async (url: string | URL | Request, options?: RequestInit) => {
            calls.push({ url: String(url), options });
            if (String(url).includes('/client/token/get/')) return json({ err_no: 0, client_token: 'fixture-public-token' });
            return json({ err_no: 0, data: { result_groups: [{ id: 'tracks', data: [{ entity: { track: { base_info: { id: '123', name: 'Fixture' }, player_info: { secret: true } } } }], has_more: false }] } });
        });
        const api = factory(fetcher as typeof fetch);
        expect(await api.request('login_status')).toEqual({ ok: true, data: null });
        expect(await api.request('not-supported' as never)).toMatchObject({ ok: false, error: { code: 'unsupported' } });
        expect(await api.request('search', { query: {} } as never)).toMatchObject({ ok: false, error: { code: 'invalid-response' } });
        expect(calls).toHaveLength(0);
        const result = await api.request('search', { query: 'fixture', limit: 1 });
        expect(result).toMatchObject({ ok: true, data: { items: [{ id: '123' }], hasMore: false } });
        expect(JSON.stringify(result)).not.toContain('player_info');
        expect(calls).toHaveLength(2);
        expect(calls.every(call => call.options?.credentials === 'omit')).toBe(true);
    });
    it('退出后拒绝旧匿名搜索结果，即使退出前后都是未登录', async () => {
        host();
        let finish!: (response: Response) => void;
        let markStarted!: () => void;
        const started = new Promise<void>(resolve => { markStarted = resolve; });
        const api = factory((async (url: string | URL | Request) => {
            if (String(url).includes('/client/token/get/')) return json({ client_token: 'fixture-public' });
            return new Promise<Response>(resolve => { finish = resolve; markStarted(); });
        }) as typeof fetch);
        const pending = api.request('search', { query: 'fixture', limit: 1 });
        await started;
        expect(await api.request('logout')).toEqual({ ok: true, data: null });
        finish(json({ data: { result_groups: [{ id: 'tracks', data: [{ entity: { track: { base_info: { id: '123' } } } }], has_more: false }] } }));
        expect(await pending).toEqual({ ok: false, error: { code: 'unavailable', message: 'Qishui account changed during the request' } });
    });
    it('鉴权失效清除账号后，迟到失败保留原包错误与上游码', async () => {
        const native = host();
        const sessions = createAndroidQishuiSessions();
        sessions.set(session(sessions.deviceId));
        let finish!: (response: Response) => void;
        let markStarted!: () => void;
        const started = new Promise<void>(resolve => { markStarted = resolve; });
        const api = factory((async (url: string | URL | Request) => {
            if (String(url).includes('/client/token/get/')) return json({ client_token: 'fixture-public' });
            if (String(url).includes('/me/info/')) return json({ err_no: 10007 });
            return new Promise<Response>(resolve => { finish = resolve; markStarted(); });
        }) as typeof fetch);
        const pending = api.request('search', { query: 'fixture', limit: 1 });
        await started;
        expect(await api.request('login_status')).toMatchObject({ ok: false, error: { code: 'auth-required', stage: 'account', upstreamCode: '10007' } });
        expect(native.read().session).toBeNull();
        finish(json({ err_no: 10007 }));
        expect(await pending).toEqual({ ok: false, error: { code: 'auth-required', message: 'Qishui rejected the request', upstreamCode: '10007', stage: undefined } });
    });
    it('同账号正常续期不丢弃在途搜索，认证自身写会话照常成功', async () => {
        host();
        const sessions = createAndroidQishuiSessions();
        sessions.set(session(sessions.deviceId));
        let finish!: (response: Response) => void;
        let markStarted!: () => void;
        const started = new Promise<void>(resolve => { markStarted = resolve; });
        const api = factory((async (url: string | URL | Request) => {
            if (String(url).includes('/client/token/get/')) return json({ client_token: 'fixture-public' });
            if (String(url).includes('/me/info/')) return json({ data: { my_info: { id: 'fixture-user', nickname: 'Listener', is_vip: false } } });
            return new Promise<Response>(resolve => { finish = resolve; markStarted(); });
        }) as typeof fetch);
        const pending = api.request('search', { query: 'fixture', limit: 1 });
        await started;
        expect(await api.request('login_status')).toMatchObject({ ok: true, data: { id: 'fixture-user' } });
        expect(sessions.revision).toBe(3);
        finish(json({ data: { result_groups: [{ id: 'tracks', data: [{ entity: { track: { base_info: { id: '123' } } } }], has_more: false }] } }));
        expect(await pending).toMatchObject({ ok: true, data: { items: [{ id: '123' }] } });
    });
    it('真实扫码确认过程只返回公开状态，私钥进入安全会话且签名可验证', async () => {
        const native = host();
        const fetcher = vi.fn(async (url: string | URL | Request, options?: RequestInit) => {
            const route = new URL(String(url)).pathname;
            if (route.endsWith('/get_qrcode/')) return json({ data: { token: 'fixture-qr', qrcode: 'aW1hZ2U=' } });
            if (route.endsWith('/check_qrcode/')) return json({ data: { status: 'confirmed', code: 'fixture-auth' } });
            if (route.endsWith('/access/code/get/')) return json({ data: { access_code: 'fixture-access', open_id: 'fixture-open', expires_time: 7200 } });
            if (route.endsWith('/get_access_ticket/')) {
                expect(new Headers(options?.headers).get('bd-ticket-guard-client-csr')).toBeTruthy();
                return json({}, { 'bd-ticket-guard-server-data': Buffer.from(JSON.stringify({ ticket: 'fixture-ticket', ts_sign: 'fixture-ts', client_cert: 'fixture-cert' })).toString('base64') });
            }
            expect(route).toBe('/api/luna/v1/platform/me/info/');
            return json({ data: { my_info: { id: 'fixture-user', nickname: 'Listener', is_vip: false } } });
        });
        const api = factory(fetcher as typeof fetch);
        const keyResult = await api.request<{ key: string }>('login_qr_key');
        if (!keyResult.ok) throw new Error('QR fixture failed');
        const result = await api.request('login_qr_check', { key: keyResult.data.key });
        expect(result).toEqual({ ok: true, data: { state: 'confirmed' } });
        const saved = native.read().session as ReturnType<typeof session>;
        expect(saved.guardKey).toContain('BEGIN PRIVATE KEY');
        expect(native.read().revision).toBe(2);
        const accountCall = fetcher.mock.calls.find(call => String(call[0]).includes('/me/info/'))!;
        const signed = JSON.parse(Buffer.from(new Headers(accountCall[1]?.headers).get('bd-ticket-guard-client-data')!, 'base64').toString());
        expect(verify('sha256', Buffer.from(`ticket=fixture-ticket&path=/api/luna/v1/platform/me/info/&timestamp=${signed.timestamp}`), createPublicKey(saved.guardKey), Buffer.from(signed.req_sign, 'base64'))).toBe(true);
        expect(JSON.stringify(result)).not.toContain('fixture-ticket');
        expect(await api.request('logout')).toEqual({ ok: true, data: null });
        expect(native.read().session).toBeNull();
        expect(native.read().revision).toBe(3);
    });
    it('退出后迟到的账号读取不会恢复旧会话', async () => {
        const native = host();
        const sessions = createAndroidQishuiSessions();
        sessions.set(session(sessions.deviceId));
        let finish!: (response: Response) => void;
        const api = factory((() => new Promise<Response>(resolve => { finish = resolve; })) as typeof fetch);
        const pending = api.request('login_status');
        await api.request('logout');
        finish(json({ data: { my_info: { id: 'fixture-user', nickname: 'Listener' } } }));
        expect(await pending).toEqual({ ok: true, data: null });
        expect(native.read().session).toBeNull();
    });
    it.each([false, true])('登录后读取媒体播放信息，账号票据不进入媒体请求（加密=%s）', async encrypted => {
        host();
        const sessions = createAndroidQishuiSessions();
        sessions.set(session(sessions.deviceId));
        // 匿名真请求已确认：mget 返回 vod-luna.douyin.com 播放信息，音频位于 365yg.com。
        // 这里只使用虚构地址与票据，验证锁定协议的二次请求及加密拒绝，不能代替真实账号验收。
        const api = factory((async (input: string | URL | Request, options?: RequestInit) => {
            const url = new URL(String(input));
            if (url.pathname.endsWith('/client/token/get/')) return json({ client_token: 'fixture-public' });
            if (url.pathname.endsWith('/media/mget/')) return json({ data: { media_list: [{ track_entity: {
                base_info: { id: '123' }, player_info: { full: { video_model_info: {
                    video_model: '{"video_list":[]}', url_player_info: 'https://vod-luna.douyin.com/?fixture=public',
                } } },
            } }] } });
            expect(url.hostname).toBe('vod-luna.douyin.com');
            expect(options?.method).toBe('GET');
            expect(options?.credentials).toBe('omit');
            const headers = new Headers(options?.headers);
            expect(headers.get('access-token')).toBeNull();
            expect(headers.get('bd-ticket-guard-client-data')).toBeNull();
            expect(headers.get('bd-ticket-guard-client-cert')).toBeNull();
            return json({ Result: { Data: { PlayInfoList: [{ MainPlayUrl: 'https://v95-se-zjwztc-default.365yg.com/fixture',
                Quality: 'medium', Bitrate: 128000, Encrypt: encrypted ? 1 : 0 }] } } });
        }) as typeof fetch);
        const result = await api.request('audio', { id: '123', quality: 'standard' });
        expect(result).toMatchObject(encrypted
            ? { ok: false, error: { code: 'unsupported', message: 'Qishui returned protected audio only; decryption is disabled' } }
            : { ok: true, data: { url: 'https://v95-se-zjwztc-default.365yg.com/fixture', quality: 'standard', preview: false } });
        expect(JSON.stringify(result)).not.toContain('fixture-ticket');
    });
    it('原包拒绝受保护音频，不返回密钥或伪造播放地址', async () => {
        host();
        const api = factory((async (url: string | URL | Request) => String(url).includes('/client/token/get/') ? json({ client_token: 'fixture-public' }) : json({ data: { media_list: [{ track_entity: { base_info: { id: '123' }, player_info: { full: { video_model_info: { video_model: { video_list: [{ main_url: 'https://v.douyinvod.com/protected', Encrypt: 1 }] } } } } } }] } })) as typeof fetch);
        expect(await api.request('audio', { id: '123', quality: 'standard' })).toMatchObject({ ok: false, error: { code: 'unsupported', message: 'Qishui returned protected audio only; decryption is disabled' } });
    });
});
