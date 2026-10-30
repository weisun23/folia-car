import { Capacitor } from '@capacitor/core';

// Android 在线接口使用原生 HTTP，避免 WebView CORS 丢失请求头和登录 Cookie。
const MUSIC_HOST_SUFFIXES = ['163.com', '163yun.com', '126.net', 'qq.com', 'kugou.com', 'kugou.cloud', 'kgimg.com'];
const PUBLIC_YOUTUBE_HOSTS = ['music.youtube.com', 'www.youtube.com', 'youtubei.googleapis.com'];

/** 仅在真正的 Android Capacitor 容器里改变既有平台的传输。 */
export const isAndroidMusicRuntime = (): boolean => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

/** 将官方接口包的 Fetch 调用交给原生网络，失败状态和正文保持原样。 */
export const androidFetch: typeof fetch = async (input, init) => {
    // Chromium 的 Request guard 会删除 Cookie、Referer、User-Agent；原生请求必须先保存显式头。
    const suppliedHeaders = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    const request = new Request(input, init);
    const target = new URL(request.url);
    const allowed = target.hostname === 'api.tencentmusic.com' || target.hostname === 'ssl.ptlogin2.weiyun.com'
        || PUBLIC_YOUTUBE_HOSTS.includes(target.hostname)
        || MUSIC_HOST_SUFFIXES.some(host => target.hostname === host || target.hostname.endsWith(`.${host}`));
    if (!['http:', 'https:'].includes(target.protocol) || !allowed) {
        throw new Error(`不支持的音乐接口主机：${target.hostname}`);
    }
    if (target.protocol === 'http:') target.protocol = 'https:';
    if (request.signal.aborted) throw request.signal.reason ?? new DOMException('请求已取消', 'AbortError');
    const headers = { ...Object.fromEntries(request.headers.entries()), ...Object.fromEntries(suppliedHeaders.entries()) };
    const body = ['GET', 'HEAD'].includes(request.method) ? undefined
        : btoa(Array.from(new Uint8Array(await request.arrayBuffer()), byte => String.fromCharCode(byte)).join(''));
    const { FoliaCar } = await import('../nativeBridge');
    // CapacitorHttp 在 JSON 响应头下强制按 UTF8 解析；xeapi 必须始终保留原始密文字节。
    const pending = FoliaCar.rawMusicRequest({ url: target.href, method: request.method, headers, ...(body !== undefined ? { data: body, dataType: 'file' } : {}), connectTimeout: 20_000, readTimeout: 30_000, disableRedirects: request.redirect === 'manual' });
    // 原生网络没有取消方法：停止等待迟到结果，原生请求受自身超时约束。
    const answer = await new Promise<Awaited<typeof pending>>((resolve, reject) => {
        const abort = () => reject(request.signal.reason ?? new DOMException('请求已取消', 'AbortError'));
        request.signal.addEventListener('abort', abort, { once: true });
        pending.then(resolve, reject).finally(() => request.signal.removeEventListener('abort', abort));
    });
    const responseHeaders = new Headers();
    const responseCookies: string[] = [];
    Object.entries(answer.headers).forEach(([name, values]) => {
        for (const value of Array.isArray(values) ? values : [values]) {
            responseHeaders.append(name, value);
            if (name.toLowerCase() === 'set-cookie') responseCookies.push(value);
        }
    });
    const responseBody = Uint8Array.from(atob(answer.data), character => character.charCodeAt(0));
    const response = new Response([204, 205, 304].includes(answer.status) ? null : responseBody, { status: answer.status, headers: responseHeaders });
    // 车机旧 WebView 尚无 getSetCookie，保留逐跳扫码登录必须读取的重复头。
    Object.defineProperty(response.headers, 'getSetCookie', { value: () => [...responseCookies] });
    return response;
};
