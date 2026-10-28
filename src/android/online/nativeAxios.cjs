const { Buffer } = require('buffer/');

// 官方 Node API 的 axios 调用只替换网络层，参数、签名和响应解析仍由官方模块处理。
// androidFetch 由构建器以静态 ESM 引用注入，浏览器产物不能留下外部模块的动态 require。
const axios = async config => {
    const url = new URL(config.url, config.baseURL);
    Object.entries(config.params ?? {}).forEach(([key, value]) => { if (value !== undefined && value !== null) url.searchParams.set(key, String(value)); });
    const headers = new Headers(Object.entries(config.headers ?? {}).filter(([, value]) => value !== undefined && value !== null).map(([key, value]) => [key, String(value)]));
    let body = config.data;
    if (body && typeof body === 'object' && !(body instanceof Uint8Array)) { body = JSON.stringify(body); if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json'); }
    if (typeof body === 'string' && !headers.has('Content-Type')) headers.set('Content-Type', 'application/x-www-form-urlencoded');
    if (body instanceof Uint8Array && !headers.has('Content-Type')) headers.set('Content-Type', 'application/octet-stream');
    const response = await androidFetch(url.href, { method: config.method ?? 'GET', headers, ...(body !== undefined ? { body } : {}) });
    const responseHeaders = Object.fromEntries(response.headers.entries());
    const cookies = response.headers.getSetCookie?.() ?? [];
    if (cookies.length) responseHeaders['set-cookie'] = cookies;
    let data;
    if (config.responseType === 'arraybuffer') data = Buffer.from(await response.arrayBuffer());
    else { const text = await response.text(); try { data = JSON.parse(text); } catch { data = text; } }
    if (!response.ok) throw Object.assign(new Error(`音乐接口 HTTP ${response.status}`), { response: { status: response.status, data, headers: responseHeaders } });
    return { status: response.status, data, headers: responseHeaders };
};
axios.get = (url, config = {}) => axios({ ...config, url, method: 'GET' });
axios.post = (url, data, config = {}) => axios({ ...config, url, data, method: 'POST' });
axios.default = axios;
module.exports = axios;
