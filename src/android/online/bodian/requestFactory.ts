import { Buffer } from 'buffer/';
import type { BodianRequestFactory, BodianRequest, BodianResponse } from 'bodian-music-api';

// 仅适配波点包使用的 Node 请求事件契约；原生 fetcher 负责域名边界和 GET 正文传输。
type Listener = (...values: unknown[]) => void;

function eventTarget() {
    const listeners = new Map<string, Listener[]>();
    return {
        on(event: string, listener: Listener) {
            listeners.set(event, [...(listeners.get(event) || []), listener]);
            return this;
        },
        emit(event: string, ...values: unknown[]) {
            for (const listener of listeners.get(event) || []) listener(...values);
        },
    };
}

/** 将原包的 setHeader/end/destroy 转为注入的私有原生传输，不构造会拒绝 GET 正文的 Request。 */
export function createBodianRequestFactory(fetcher: typeof fetch): BodianRequestFactory {
    return ({ url, method }, onResponse) => {
        const controller = new AbortController();
        const headers: Record<string, string> = {};
        let destroyed = false;
        let ended = false;
        const request = {
            ...eventTarget(),
            setHeader(name: string, value: string) { headers[name] = value; },
            destroy() { destroyed = true; controller.abort(); },
            abort() { this.destroy(); },
            end(body?: string) {
                if (ended || destroyed) return;
                ended = true;
                void (async () => {
                    let incoming: ReturnType<typeof eventTarget> | undefined;
                    try {
                        // 保留 Dart UA、签名与 JSON 正文，禁止环境 Cookie 和隐式重定向携带凭据。
                        const response = await fetcher(url, { method, headers, body, signal: controller.signal, credentials: 'omit', redirect: 'error' });
                        if (destroyed) return;
                        const responseHeaders: Record<string, string | string[]> = {};
                        response.headers.forEach((value, name) => { responseHeaders[name.toLowerCase()] = value; });
                        const cookies = response.headers.getSetCookie?.();
                        if (cookies?.length) responseHeaders['set-cookie'] = cookies;
                        incoming = eventTarget();
                        onResponse(Object.assign(incoming, { statusCode: response.status, headers: responseHeaders }) as unknown as BodianResponse);
                        if (destroyed) return;
                        const bytes = Buffer.from(await response.arrayBuffer());
                        if (destroyed) return;
                        incoming.emit('data', bytes);
                        if (!destroyed) incoming.emit('end');
                    } catch (error) {
                        if (!destroyed) (incoming || request).emit('error', error);
                    }
                })();
            },
        };
        return request as unknown as BodianRequest;
    };
}
