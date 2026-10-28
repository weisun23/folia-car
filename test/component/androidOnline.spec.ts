import { test, expect } from '@playwright/test';
import { createCipheriv, createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import path from 'node:path';
import { build } from 'vite';
import { androidMusicApiPlugin } from '../../dev/android/buildMusicApi.mjs';

// 真实 Chromium 导入 Vite 最终 ESM；宿主只返回离线协议夹具，绝不读取用户会话或访问平台。
type RawRequest = { url: string; method: string; headers: Record<string, string>; data?: string };
const captured: RawRequest[] = [];
let server: Server;
let origin: string;
let apiEntry: string;
let httpEntry: string;

/** 保留真实上游密钥校验及解密过程，仅用公开协议常量生成本测试的假握手。 */
function nativeAnswer(options: RawRequest) {
    captured.push(options);
    const url = new URL(options.url);
    let body: unknown = { code: 200, result: { songs: [{ id: 42 }] }, data: { lists: [] }, allData: [] };
    if (url.pathname === '/api/bsr/sk/get') {
        const params = new URLSearchParams(Buffer.from(options.data ?? '', 'base64').toString());
        const timestamp = params.get('timestamp') ?? '';
        const nonce = params.get('nonce') ?? '';
        const key = Buffer.alloc(32); key[0] = 9;
        const cipher = createCipheriv('aes-256-ecb', Buffer.from('ab1d5a430f6bb04a3f01e81ddd72bd916d5ce591248ac128714806d7f8fb1b84', 'hex'), null);
        const encryptedData = Buffer.concat([cipher.update(JSON.stringify({ publicKey: key.toString('base64'), version: 'offline-fixture', sk: 'dummy-key' })), cipher.final()]).toString('base64');
        const signature = createHmac('sha256', 'mUHCwVNWJbunMqAHf5MImuirT6plvs6VSFW62MGHstFQxhBGdEoIhLItH3djc4+FB/OKty3+lL2rGeoFBpVe5g==').update(timestamp + nonce).digest('base64');
        body = { code: 200, data: { timestamp, signature, encryptedData } };
    } else if (url.hostname.endsWith('kugou.com')) {
        body = { status: 1, error_code: 0, data: { lists: [] } };
    }
    return { status: 200, headers: { 'Content-Type': 'application/json' }, data: Buffer.from(JSON.stringify(body)).toString('base64'), url: options.url };
}

async function finalBundle(includeApis: boolean): Promise<{ entry: string; files: Map<string, string | Uint8Array> }> {
    const entry = path.resolve('src/android/online/finalSmokeEntry.js').replaceAll('\\', '/');
    const code = `export { androidFetch } from ${JSON.stringify(path.resolve('src/android/online/nativeHttp.ts').replaceAll('\\', '/'))};\n`
        + (includeApis ? 'export { requestNetease, requestKugou, requestQq } from "virtual:android-music-apis";' : '');
    const previous = process.env.FOLIA_ANDROID;
    process.env.FOLIA_ANDROID = 'true';
    try {
        const result = await build({ configFile: false, logLevel: 'error', plugins: [
            { name: 'android-offline-smoke-entry', resolveId: id => id.endsWith('finalSmokeEntry.js') ? '\0android-final-smoke' : undefined, load: id => id === '\0android-final-smoke' ? code : undefined },
            androidMusicApiPlugin(),
        ], build: { write: false, target: 'es2022', minify: false, lib: { entry, formats: ['es'], fileName: 'smoke' } } });
        const built = Array.isArray(result) ? result[0] : result;
        if (!('output' in built)) throw new Error('浏览器回归需要 Vite 的最终产物');
        const output = built.output;
        const main = output.find(chunk => chunk.type === 'chunk' && chunk.isEntry);
        if (!main) throw new Error('没有生成 ESM 入口');
        return { entry: main.fileName, files: new Map(output.map(chunk => [chunk.fileName, chunk.type === 'chunk' ? chunk.code : chunk.source])) };
    } finally {
        if (previous === undefined) delete process.env.FOLIA_ANDROID; else process.env.FOLIA_ANDROID = previous;
    }
}

test.beforeAll(async () => {
    const apis = await finalBundle(true);
    const http = await finalBundle(false);
    const files = new Map<string, string | Uint8Array>();
    for (const [name, content] of apis.files) files.set(`/apis/${name}`, content);
    for (const [name, content] of http.files) files.set(`/http/${name}`, content);
    server = createServer((request, response) => {
        const pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
        if (pathname === '/') { response.setHeader('Content-Type', 'text/html'); response.end('<!doctype html><title>Android offline regression</title>'); return; }
        const content = files.get(pathname);
        if (content === undefined) { response.writeHead(404); response.end(); return; }
        response.setHeader('Content-Type', 'text/javascript'); response.end(content);
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('离线服务器未取得端口');
    origin = `http://127.0.0.1:${address.port}`;
    apiEntry = `${origin}/apis/${apis.entry}`; httpEntry = `${origin}/http/${http.entry}`;
});

test.afterAll(async () => { if (server) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); });
test.beforeEach(async ({ page }) => {
    captured.length = 0;
    await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort('blockedbyclient'));
    await page.exposeFunction('__androidRawRequest', nativeAnswer);
    await page.addInitScript(() => {
        const runtime = globalThis as any;
        runtime.androidBridge = {};
        runtime.Capacitor = { PluginHeaders: [{ name: 'FoliaCar', methods: [{ name: 'rawMusicRequest', rtype: 'promise' }] }], nativePromise: (_plugin: string, _method: string, options: unknown) => runtime.__androidRawRequest(options) };
    });
    await page.goto(origin);
});

test('最终纯 ESM 可以直接导入并调用三家官方协议模块', async ({ page, browser }, testInfo) => {
    const result = await page.evaluate(async href => {
        const api = await import(href);
        const netease = await api.requestNetease('/cloudsearch', { keywords: 'offline-fixture', limit: 1 });
        const kugou = await api.requestKugou('search', { keywords: 'offline-fixture', pagesize: 1 });
        const qq = await api.requestQq(new Request('https://offline.invalid/login/channels'), { QQ_SESSION_SECRET: '1'.repeat(64) });
        return { netease: netease.status, kugou: kugou.status, qq: qq.status };
    }, apiEntry);
    expect(result).toEqual({ netease: 200, kugou: 200, qq: 200 });
    expect(captured.some(request => request.url.includes('/v3/search/song'))).toBe(true);
    const requireType = await page.evaluate(() => typeof (globalThis as any).require);
    expect(requireType).toBe('undefined');
    await testInfo.attach('final-esm-browser.json', { body: JSON.stringify({ chromium: browser.version(), requireType, result }), contentType: 'application/json' });
});

test('真实 Chromium 的受限头完整进入原生桥，并兼容 Request 输入', async ({ page, browser }, testInfo) => {
    const requestHeaders = { Cookie: 'MUSIC_U=dummy==', Referer: 'https://music.163.com/', 'User-Agent': 'FoliaAndroidOffline/1.0' };
    await page.evaluate(async ({ href, headers }) => {
        const { androidFetch } = await import(href);
        const input = new Request('https://music.163.com/api/offline', { method: 'POST', body: 'id=42' });
        await androidFetch(input, { headers: new Headers(headers) });
        await androidFetch(new Request('https://music.163.com/api/offline-request', { headers: { 'X-Request-Input': 'retained' } }));
    }, { href: httpEntry, headers: requestHeaders });
    expect(captured[0]).toMatchObject({ method: 'POST', data: Buffer.from('id=42').toString('base64'), headers: { cookie: requestHeaders.Cookie, referer: requestHeaders.Referer, 'user-agent': requestHeaders['User-Agent'] } });
    expect(captured[1].headers['x-request-input']).toBe('retained');
    await testInfo.attach('native-header-browser.json', { body: JSON.stringify({ chromium: browser.version(), requests: captured }), contentType: 'application/json' });
});

test('最终网易产物覆盖登出条件路由和公开动态听歌记录路由', async ({ page, browser }, testInfo) => {
    const result = await page.evaluate(async href => {
        const api = await import(href);
        const answers = [];
        for (const route of ['/logout', '/user/record']) {
            try {
                const response = await api.requestNetease(route, { uid: '42', type: '0', cookie: 'MUSIC_U=dummy' });
                answers.push({ route, code: response.body.code });
            } catch (error) { answers.push({ route, error: String(error) }); }
        }
        return answers;
    }, apiEntry);
    expect(result).toEqual([{ route: '/logout', code: 200 }, { route: '/user/record', code: 200 }]);
    expect(captured.some(request => new URL(request.url).pathname === '/eapi/logout')).toBe(true);
    expect(captured.some(request => new URL(request.url).pathname === '/weapi/v1/play/record')).toBe(true);
    await testInfo.attach('netease-route-browser.json', { body: JSON.stringify({ chromium: browser.version(), result, paths: captured.map(request => new URL(request.url).pathname) }), contentType: 'application/json' });
});
