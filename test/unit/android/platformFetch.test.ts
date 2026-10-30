import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPlatformFetch } from '../../../src/android/online/platformFetch';

// 私有桥必须保留波点的 GET 正文与账号相关头，不能交给浏览器 Request guard。
afterEach(() => vi.useRealTimers());
describe('私有协议原生 HTTP 适配', () => {
    it('原样发送 GET JSON 正文和受限头，原生字节结果保留重复 Cookie', async () => {
        let id = '';
        let packet: Record<string, unknown> = {};
        const client = createPlatformFetch('bodian', { requestHttp(requestId, provider, json) {
            id = requestId; packet = { provider, ...JSON.parse(json) };
        } });
        const pending = client.fetch('https://bd-api.kuwo.cn/test', {
            method: 'GET', headers: { 'User-Agent': 'Dart/3.6', 'Content-Type': 'application/json' }, body: '{"id":123}',
        });
        await vi.waitFor(() => expect(id).not.toBe(''));
        expect(packet).toMatchObject({ provider: 'bodian', method: 'GET' });
        expect(Buffer.from(String(packet.data), 'base64').toString()).toBe('{"id":123}');
        expect(packet.headers).toMatchObject({ 'user-agent': 'Dart/3.6', 'content-type': 'application/json' });
        client.complete(id, JSON.stringify({ status: 200, headers: { 'Set-Cookie': ['a=1', 'b=2'] }, data: Buffer.from('ok').toString('base64') }));
        const response = await pending;
        expect(await response.text()).toBe('ok');
        expect(response.headers.getSetCookie()).toEqual(['a=1', 'b=2']);
    });
    it('取消请求后不接受迟到结果，保留 AbortError', async () => {
        let id = '';
        const client = createPlatformFetch('qishui', { requestHttp(requestId) { id = requestId; } });
        const controller = new AbortController();
        const pending = client.fetch('https://open.douyin.com/test', { signal: controller.signal });
        const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
        await vi.waitFor(() => expect(id).not.toBe(''));
        controller.abort();
        client.complete(id, JSON.stringify({ status: 200, headers: {}, data: '' }));
        await rejected;
    });
    it('拒绝原生传输错误及不允许的重定向', async () => {
        const requests: string[] = [];
        const client = createPlatformFetch('qishui', { requestHttp(id) { requests.push(id); } });
        const first = client.fetch('https://open.douyin.com/test');
        const failed = expect(first).rejects.toThrow('network');
        await vi.waitFor(() => expect(requests.length).toBe(1));
        client.complete(requests[0], JSON.stringify({ error: { code: 'network', message: 'network' } }));
        await failed;
        const second = client.fetch('https://open.douyin.com/test', { redirect: 'error' });
        const redirected = expect(second).rejects.toThrow(/redirect/i);
        await vi.waitFor(() => expect(requests.length).toBe(2));
        client.complete(requests[1], JSON.stringify({ status: 302, headers: { Location: 'https://other.example' }, data: '' }));
        await redirected;
    });
});
