// 私有协议 HTTP 只传字节和业务头，避免浏览器 Request 丢弃 GET 正文或受限头。
import type { PlatformMusicProvider as Platform } from '../nativeBridge';
interface HttpBridge { requestHttp(id: string, provider: Platform, json: string): void }
interface HttpResult { status: number; headers: Record<string, string | string[]>; data: string; error?: { code: string; message: string } }

export function createPlatformFetch(provider: Platform, bridge: HttpBridge): { fetch: typeof fetch; complete(id: string, json: string): void } {
    let sequence = 0;
    const pending = new Map<string, { resolve(value: HttpResult): void; reject(error: unknown): void }>();
    const complete = (id: string, json: string) => {
        const entry = pending.get(id);
        if (!entry) return;
        try {
            const result = JSON.parse(json) as HttpResult;
            if (result.error) entry.reject(new Error(result.error.message || result.error.code));
            else if (!Number.isInteger(result.status) || result.status < 200 || result.status > 599 || typeof result.data !== 'string'
                || result.data.length > 12 * 1024 * 1024) entry.reject(new Error('Invalid native music response'));
            else entry.resolve(result);
        } catch { entry.reject(new Error('Invalid native music response')); }
    };
    const fetcher: typeof fetch = async (input, init = {}) => {
        const original = typeof Request !== 'undefined' && input instanceof Request ? input : null;
        const url = original?.url ?? String(input);
        const method = String(init.method ?? original?.method ?? 'GET').toUpperCase();
        const headers = Object.fromEntries(new Headers(init.headers ?? original?.headers).entries());
        const signal = init.signal ?? original?.signal;
        if (signal?.aborted) throw signal.reason ?? new DOMException('Aborted', 'AbortError');
        // Response 只读取正文，不会像 Request 那样禁止 GET body。
        const body = init.body !== undefined && init.body !== null ? await new Response(init.body).arrayBuffer()
            : original && !['GET', 'HEAD'].includes(method) ? await original.arrayBuffer() : null;
        if (body && body.byteLength > 8 * 1024 * 1024) throw new Error('Music request is too large');
        if (signal?.aborted) throw signal.reason ?? new DOMException('Aborted', 'AbortError');
        const id = `${provider}:${Date.now()}:${++sequence}`;
        const result = await new Promise<HttpResult>((resolve, reject) => {
            const abort = () => finish(undefined, signal?.reason ?? new DOMException('Aborted', 'AbortError'));
            const timer = setTimeout(() => finish(undefined, new DOMException('Music request timed out', 'TimeoutError')), 30000);
            const finish = (value?: HttpResult, error?: unknown) => {
                if (!pending.delete(id)) return;
                clearTimeout(timer);
                signal?.removeEventListener('abort', abort);
                if (error) reject(error); else resolve(value!);
            };
            pending.set(id, { resolve: value => finish(value), reject: error => finish(undefined, error) });
            signal?.addEventListener('abort', abort, { once: true });
            try {
                bridge.requestHttp(id, provider, JSON.stringify({ url, method, headers, ...(body ? {
                    data: btoa(Array.from(new Uint8Array(body), value => String.fromCharCode(value)).join('')), dataType: 'base64',
                } : {}) }));
            } catch { finish(undefined, new Error('Native music transport is unavailable')); }
        });
        if (init.redirect === 'error' && result.status >= 300 && result.status < 400) throw new Error('Music redirect refused');
        const responseHeaders = new Headers();
        const cookies: string[] = [];
        for (const [name, raw] of Object.entries(result.headers ?? {})) {
            for (const value of Array.isArray(raw) ? raw : [raw]) {
                responseHeaders.append(name, value);
                if (name.toLowerCase() === 'set-cookie') cookies.push(value);
            }
        }
        const bytes = Uint8Array.from(atob(result.data), value => value.charCodeAt(0));
        const response = new Response([204, 205, 304].includes(result.status) ? null : bytes, { status: result.status, headers: responseHeaders });
        Object.defineProperty(response.headers, 'getSetCookie', { value: () => [...cookies] });
        return response;
    };
    return { fetch: fetcher, complete };
}
