import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { gzipSync } from 'node:zlib';
import { createAndroidBodianProtocol } from '@/android/online/bodian/protocol';
import { createBodianRequestFactory } from '@/android/online/bodian/requestFactory';

// 用真实 0.1.2 协议包验证宿主契约，测试票据仅为人工夹具。
const deviceId = '0123456789abcdef0123456789abcdef';
const user = { id: '123', nickname: '测试', avatarUrl: '' };
let state: { deviceId: string; session: unknown; revision: number };
let writeError = '';
let writes: string[];
const jsonResponse = (value: unknown) => new Response(JSON.stringify(value));
const fetchOf = (handler: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>) => handler as typeof fetch;

beforeEach(() => {
    state = { deviceId, session: null, revision: 0 }; writes = []; writeError = '';
    vi.stubGlobal('FoliaProtocolNative', {
        readState: (provider: string) => { expect(provider).toBe('bodian'); return JSON.stringify(state); },
        writeState: (provider: string, value: string) => {
            expect(provider).toBe('bodian'); writes.push(value);
            if (!writeError) state = JSON.parse(value);
            return writeError;
        },
    });
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('波点真实包私有协议', () => {
    it('首次生成的设备标识只存入私有状态且可稳定恢复', async () => {
        state = { deviceId: null as unknown as string, session: null, revision: 0 };
        const fetcher = fetchOf(async () => { throw new Error('不应联网'); });
        const first = createAndroidBodianProtocol(fetcher);
        expect(state.deviceId).toMatch(/^[a-f0-9]{32}$/);
        expect(state.revision).toBe(1);
        const restored = createAndroidBodianProtocol(fetcher);
        expect(await first.request('login_status')).toEqual({ ok: true, data: null });
        expect(await restored.request('login_status')).toEqual({ ok: true, data: null });
        expect(writes).toHaveLength(1);
    });

    it('保留签名 GET 的 JSON 正文、受限头和真实试听错误', async () => {
        let captured: RequestInit | undefined;
        const protocol = createAndroidBodianProtocol(fetchOf(async (input, init) => {
            captured = init;
            expect(new URL(String(input)).pathname).toBe('/api/play/music/v2/checkRight');
            return jsonResponse({ code: 200, data: { status: 3 } });
        }));
        await expect(protocol.request('audio', { id: '335156864' })).resolves.toEqual({ ok: false, error: { code: 'not-playable', message: 'Bodian preview is unavailable' } });
        expect(captured?.method).toBe('GET');
        expect(captured?.body).toBe('{"musicId":335156864,"freeSign":""}');
        expect(new Headers(captured?.headers).get('user-agent')).toBe('Dart/3.3 (dart:io)');
        expect(new Headers(captured?.headers).get('devid')).toBe(deviceId);
        expect(captured?.credentials).toBe('omit');
    });

    it.each([false, true])('响应保留 gzip 头时正确处理实际压缩=%s', async compressed => {
        const text = JSON.stringify({ code: 200, data: { resultList: [{ id: 335156864 }], total: 1 } });
        const response = new Response(compressed ? new Uint8Array(gzipSync(text)) : text, { headers: { 'Content-Encoding': 'gzip' } });
        const protocol = createAndroidBodianProtocol(fetchOf(async () => response));
        await expect(protocol.request('search', { query: '生日快乐', limit: 1 })).resolves.toMatchObject({ ok: true, data: { resultList: [{ id: 335156864 }] } });
    });

    it('登录状态仅返回公开用户并同步持久化退出与revision', async () => {
        state = { deviceId, session: { uid: '123', token: 'fixture-secret', user }, revision: 7 };
        const protocol = createAndroidBodianProtocol(fetchOf(async () => { throw new Error('不应联网'); }));
        expect(await protocol.request('login_status')).toEqual({ ok: true, data: user });
        expect(JSON.stringify(await protocol.request('login_status'))).not.toContain('fixture-secret');
        expect(await protocol.request('logout')).toEqual({ ok: true, data: null });
        expect(state).toEqual({ deviceId, session: null, revision: 8 });
    });

    it('加密存储写入失败不能伪装退出成功或回退明文', async () => {
        state = { deviceId, session: { uid: '123', token: 'fixture-secret', user }, revision: 7 };
        writeError = '安全存储不可用';
        const protocol = createAndroidBodianProtocol(fetchOf(async () => { throw new Error('不应联网'); }));
        expect(await protocol.request('logout')).toMatchObject({ ok: false, error: { code: 'unavailable' } });
        expect(state.revision).toBe(7);
        expect(writes).toHaveLength(1);
    });

    it('退出使进行中的二维码轮询失效且不保存旧账号', async () => {
        let complete!: (value: Response) => void;
        const protocol = createAndroidBodianProtocol(fetchOf(async input => {
            if (new URL(String(input)).pathname.endsWith('/qrCode')) return jsonResponse({ code: 200, data: { qrCode: 'fixture-key' } });
            return new Promise(resolve => { complete = resolve; });
        }));
        expect(await protocol.request('login_qr_key')).toEqual({ ok: true, data: { key: 'fixture-key' } });
        const pending = protocol.request('login_qr_check', { key: 'fixture-key' });
        await vi.waitFor(() => expect(complete).toBeTypeOf('function'));
        state = { ...state, revision: state.revision + 1 };
        complete(jsonResponse({ code: 200, data: { status: 3 } }));
        expect(await pending).toEqual({ ok: true, data: { state: 'expired' } });
        expect(writes).toHaveLength(0);
    });

    it('退出后迟到的二维码key被原包取消，后续轮询不能重新登录', async () => {
        let complete!: (value: Response) => void;
        const paths: string[] = [];
        const protocol = createAndroidBodianProtocol(fetchOf(async input => {
            const path = new URL(String(input)).pathname;
            paths.push(path);
            if (path.endsWith('/qrCode')) return new Promise(resolve => { complete = resolve; });
            if (path.endsWith('/qrCodeStatus')) return jsonResponse({ code: 200, data: { status: 3 } });
            return jsonResponse({ code: 200, data: { uid: '123', token: 'fixture-secret', userInfo: user } });
        }));
        const pending = protocol.request('login_qr_key');
        await vi.waitFor(() => expect(complete).toBeTypeOf('function'));
        expect(await protocol.request('logout')).toEqual({ ok: true, data: null });
        complete(jsonResponse({ code: 200, data: { qrCode: 'fixture-late-key' } }));
        const lateKey = await pending;
        expect(await protocol.request('login_qr_check', { key: 'fixture-late-key' })).toEqual({ ok: true, data: { state: 'expired' } });
        expect(lateKey).toEqual({ ok: false, error: { code: 'auth-required', message: 'Bodian request belongs to a stale account' } });
        expect(await protocol.request('login_qr_create', { key: 'fixture-late-key' })).toMatchObject({ ok: false, error: { code: 'unavailable' } });
        expect(paths).toEqual(['/api/ucenter/login/qrCode']);
        expect(state.session).toBeNull();
        expect(state.revision).toBe(1);
        expect(writes).toHaveLength(1);
    });

    it.each([false, true])('退出后拒绝迟到的真实包搜索结果，原先已登录=%s', async signedIn => {
        if (signedIn) state.session = { uid: '123', token: 'fixture-secret', user };
        let complete!: (value: Response) => void;
        const protocol = createAndroidBodianProtocol(fetchOf(async () => new Promise(resolve => { complete = resolve; })));
        const pending = protocol.request('search', { query: '测试' });
        await vi.waitFor(() => expect(complete).toBeTypeOf('function'));
        expect(await protocol.request('logout')).toEqual({ ok: true, data: null });
        complete(jsonResponse({ code: 200, data: { resultList: [{ id: 335156864 }], total: 1 } }));
        expect(await pending).toEqual({ ok: false, error: { code: 'auth-required', message: 'Bodian request belongs to a stale account' } });
    });

    it.each(['123', '456'])('登录返回账号%s时依据身份变化处理进行中的搜索', async uid => {
        state.session = { uid: '123', token: 'fixture-secret', user };
        let complete!: (value: Response) => void;
        const protocol = createAndroidBodianProtocol(fetchOf(async input => {
            const path = new URL(String(input)).pathname;
            if (path.endsWith('/qrCode')) return jsonResponse({ code: 200, data: { qrCode: 'fixture-key' } });
            if (path.endsWith('/qrCodeStatus')) return jsonResponse({ code: 200, data: { status: 3 } });
            if (path.endsWith('/users/login')) return jsonResponse({ code: 200, data: { uid, token: 'fixture-renewed', userInfo: { ...user, id: uid } } });
            return new Promise(resolve => { complete = resolve; });
        }));
        await protocol.request('login_qr_key');
        const pending = protocol.request('search', { query: '测试' });
        await vi.waitFor(() => expect(complete).toBeTypeOf('function'));
        expect(await protocol.request('login_qr_check', { key: 'fixture-key' })).toEqual({ ok: true, data: { state: 'confirmed' } });
        expect(state.revision).toBe(1);
        complete(jsonResponse({ code: 200, data: { resultList: [{ id: 335156864 }], total: 1 } }));
        if (uid === '123') expect(await pending).toMatchObject({ ok: true, data: { resultList: [{ id: 335156864 }] } });
        else expect(await pending).toEqual({ ok: false, error: { code: 'auth-required', message: 'Bodian request belongs to a stale account' } });
    });

    it('真实包确认登录时仅私有存储获得票据，公开结果不携带token', async () => {
        const protocol = createAndroidBodianProtocol(fetchOf(async input => {
            const path = new URL(String(input)).pathname;
            if (path.endsWith('/qrCode')) return jsonResponse({ code: 200, data: { qrCode: 'fixture-key' } });
            if (path.endsWith('/qrCodeStatus')) return jsonResponse({ code: 200, data: { status: 3 } });
            return jsonResponse({ code: 200, data: { uid: '123', token: 'fixture-secret', userInfo: user } });
        }));
        await protocol.request('login_qr_key');
        const result = await protocol.request('login_qr_check', { key: 'fixture-key' });
        expect(result).toEqual({ ok: true, data: { state: 'confirmed' } });
        expect(JSON.stringify(result)).not.toContain('fixture-secret');
        expect(state.session).toMatchObject({ uid: '123', token: 'fixture-secret' });
        expect(state.revision).toBe(1);
    });

    it('HTTP 401沿原包变成鉴权失败，网络异常不冒充空目录', async () => {
        const denied = createAndroidBodianProtocol(fetchOf(async () => new Response('', { status: 401 })));
        expect(await denied.request('search', { query: '测试' })).toMatchObject({ ok: false, error: { code: 'auth-required' } });
        const offline = createAndroidBodianProtocol(fetchOf(async () => { throw new Error('断网'); }));
        expect(await offline.request('search', { query: '测试' })).toMatchObject({ ok: false, error: { code: 'network' } });
    });

    it('原包鉴权失败自动清除会话后仍保留原始错误句子', async () => {
        state.session = { uid: '123', token: 'fixture-secret', user };
        const protocol = createAndroidBodianProtocol(fetchOf(async () => jsonResponse({ code: 11012 })));
        expect(await protocol.request('search', { query: '测试' })).toEqual({
            ok: false, error: { code: 'auth-required', message: 'Bodian rejected the request (code 11012)' },
        });
        expect(state.session).toBeNull();
        expect(state.revision).toBe(1);
    });
});

describe('波点 Node 请求事件适配', () => {
    it('响应读取异常触发response error并沿原包返回网络失败', async () => {
        const response = new Response('');
        response.arrayBuffer = async () => { throw new Error('连接截断'); };
        const protocol = createAndroidBodianProtocol(fetchOf(async () => response));
        expect(await protocol.request('search', { query: '测试' })).toEqual({ ok: false, error: { code: 'network', message: 'Bodian response was interrupted' } });
    });

    it('响应头规范化并保留重复 Set-Cookie，按 data/end 顺序交付', async () => {
        const events: string[] = [];
        const headers = new Headers({ 'Content-Type': 'application/json' });
        Object.defineProperty(headers, 'getSetCookie', { value: () => ['a=1', 'b=2'] });
        const response = new Response('hello');
        Object.defineProperty(response, 'headers', { value: headers });
        await new Promise<void>((resolve, reject) => {
            const request = createBodianRequestFactory(fetchOf(async () => response))({ url: 'https://bd-api.kuwo.cn/api/test', method: 'GET' }, incoming => {
                expect(incoming.statusCode).toBe(200);
                expect(incoming.headers['set-cookie']).toEqual(['a=1', 'b=2']);
                incoming.on('data', value => { events.push(value.toString()); });
                incoming.on('end', () => { events.push('end'); resolve(); });
            });
            request.on('error', reject); request.end();
        });
        expect(events).toEqual(['hello', 'end']);
    });

    it('destroy 中止底层传输且不再交付迟到响应', async () => {
        let signal: AbortSignal | null | undefined;
        let complete!: (value: Response) => void;
        const onResponse = vi.fn();
        const request = createBodianRequestFactory(fetchOf(async (_input, init) => {
            signal = init?.signal;
            return new Promise(resolve => { complete = resolve; });
        }))({ url: 'https://bd-api.kuwo.cn/api/test', method: 'GET' }, onResponse);
        request.on('error', () => {}); request.end('body'); request.destroy!();
        expect(signal?.aborted).toBe(true);
        complete(new Response('{}'));
        await Promise.resolve(); await Promise.resolve();
        expect(onResponse).not.toHaveBeenCalled();
    });

    it('真实包超时触发请求中止', async () => {
        vi.useFakeTimers();
        let signal: AbortSignal | null | undefined;
        const protocol = createAndroidBodianProtocol(fetchOf(async (_input, init) => { signal = init?.signal; return new Promise(() => {}); }));
        const pending = protocol.request('search', { query: '测试' });
        await vi.advanceTimersByTimeAsync(15001);
        expect(await pending).toMatchObject({ ok: false, error: { code: 'network', message: 'Bodian request timed out' } });
        expect(signal?.aborted).toBe(true);
    });
});
