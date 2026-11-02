import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from '@playwright/test';

// car16 功能验收：真实 HTTP、小图片、生产队列/资源与可信60Hz触摸，假数据不代表平台后端分页能力。
const output = 'release/qa/car16';
fs.mkdirSync(output, { recursive: true });
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==', 'base64');
const report = { conditions: { viewport: '1024x600', input: '120可信touchMove/2000ms，CDP异步发送', cpuThrottle: 1, boundary: '桌面Edge模拟Android桥；真实HTTP/OPFS/IndexedDB、真实封面队列与在线resource；仅分页上游与分页磁盘替换成测试端口，不代表真实平台后端分页' }, server: [], runs: [], errors: [] };
const server = http.createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost');
    const entry = { path: url.pathname, query: url.search, start: Date.now() };
    report.server.push(entry);
    response.setHeader('Access-Control-Allow-Origin', '*');
    response.setHeader('Cache-Control', 'no-store');
    if (url.pathname.startsWith('/cover/')) {
        await delay(180);
        response.setHeader('Content-Type', 'image/png');
        response.end(png);
    } else if (url.pathname === '/pages') {
        const limit = Number(url.searchParams.get('limit')), offset = Number(url.searchParams.get('offset'));
        await delay(offset ? 450 : 60);
        const count = Math.min(limit, 700 - offset);
        // 每次只生成所请求页，不能先造/回传整表再在客户端slice。
        const items = Array.from({ length: count }, (_, index) => ({ id: offset + index, name: `分页歌曲 ${offset + index}`, artists: [{ id: 1, name: '测试艺人' }], album: { id: 1, name: '测试专辑' }, duration: 180000, providerId: 'netease' }));
        response.setHeader('Content-Type', 'application/json');
        response.end(JSON.stringify({ items, total: 700, nextOffset: offset + count, hasMore: offset + count < 700 }));
    } else { response.statusCode = 404; response.end(); }
    entry.end = Date.now();
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const coverBase = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
report.conditions.browser = browser.version();

// 按绝对时刻发出输入，逐事件CDP往返不能掺入触摸发送频率。
async function drag(session, { duration = 2000, moves = 120, end = true } = {}) {
    const pending = [], times = [];
    const start = performance.now();
    const send = (type, x, y) => {
        times.push({ type, at: performance.now() - start });
        pending.push(session.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1, force: 1, radiusX: 1, radiusY: 1 }] }));
    };
    send('touchStart', 650, 430);
    const corners = [[0, 0], [-260, 0], [-260, -150], [0, -150], [0, 0]];
    for (let index = 1; index <= moves; index++) {
        const wait = index * duration / moves - (performance.now() - start);
        if (wait > 0) await delay(wait);
        const progress = index / moves * 4, segment = Math.min(3, Math.floor((index - .01) / moves * 4));
        const fraction = progress - segment, a = corners[segment], b = corners[segment + 1];
        send('touchMove', 650 + a[0] + (b[0] - a[0]) * fraction, 430 + a[1] + (b[1] - a[1]) * fraction);
    }
    if (end) send('touchEnd');
    await Promise.all(pending);
    return { times, elapsed: performance.now() - start };
}

async function setup(flags = '') {
    const page = await browser.newPage({ viewport: { width: 1024, height: 600 }, hasTouch: true, serviceWorkers: 'block' });
    page.on('pageerror', error => report.errors.push(error.message));
    await page.addInitScript(() => {
        window.__car16Browser = { events: [], frame: 0, ids: 0, running: true, transforms: [] };
        const reading = window.__car16Browser;
        const record = (type, details = {}) => reading.events.push({ type, at: performance.now(), frame: reading.frame, ...details });
        const originalFetch = window.fetch;
        window.fetch = async (...args) => {
            const url = String(args[0]);
            const relevant = /\/cover\/|\/pages\?/.test(url);
            if (relevant) record('http-start', { url });
            const result = await originalFetch(...args);
            if (relevant) record('http-response', { url });
            return result;
        };
        for (const type of ['touchstart', 'touchmove', 'touchend', 'pointerdown', 'pointermove', 'pointerup']) document.addEventListener(type, event => record(type, { trusted: event.isTrusted }), { capture: true, passive: true });
        const seen = new WeakMap();
        const observeImage = image => {
            if (!image.getAttribute('src')) return;
            const previous = seen.get(image);
            if (previous?.src === image.src) return;
            const id = previous?.id ?? ++reading.ids;
            seen.set(image, { id, src: image.src });
            image.dataset.car16Image = String(id);
            record('image-src', { id, src: image.src, card: image.closest('[data-grid-map-item-id],[data-folia-grid-item-id]')?.getAttribute('data-grid-map-item-id') ?? image.closest('[data-folia-grid-item-id]')?.getAttribute('data-folia-grid-item-id') });
        };
        new MutationObserver(mutations => {
            for (const mutation of mutations) {
                if (mutation.type === 'attributes' && mutation.target instanceof HTMLImageElement) observeImage(mutation.target);
                for (const node of mutation.addedNodes) if (node instanceof Element) {
                    if (node instanceof HTMLImageElement) observeImage(node);
                    node.querySelectorAll('img').forEach(observeImage);
                }
            }
        }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['src'] });
        document.addEventListener('load', event => { if (event.target instanceof HTMLImageElement) record('image-load', { id: seen.get(event.target)?.id, src: event.target.src }); }, true);
        const tick = now => {
            if (!reading.running) return;
            reading.frame++;
            const canvas = document.querySelector('[data-car-wall-canvas]');
            if (canvas && canvas.style.transform !== reading.lastTransform) {
                reading.lastTransform = canvas.style.transform;
                reading.transforms.push({ at: now, transform: canvas.style.transform });
            }
            requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
    });
    await page.goto(`http://127.0.0.1:4184/dev/android-wall-perf.html?cover-base=${encodeURIComponent(coverBase)}&${flags}`, { waitUntil: 'domcontentloaded' });
    await page.locator('[data-car-wall-canvas="directory"]').waitFor();
    const session = await page.context().newCDPSession(page);
    await session.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    return { page, session };
}

async function read(page) {
    return page.evaluate(() => ({ ...window.__car16Browser, probe: window.__car16Events ?? [] }));
}

function movingAt(events, at) {
    return events.filter(event => event.type === 'moving' && event.at <= at).at(-1)?.moving ?? false;
}

try {
    for (const kind of (process.argv.includes('--pages-only') ? [] : process.argv.includes('--collection-only') ? ['collection'] : ['directory', 'collection'])) {
        const { page, session } = await setup();
        if (kind === 'collection') await page.locator('[data-perf-collection]').click();
        await page.waitForFunction(() => [...document.images].filter(image => image.complete && image.naturalWidth > 0).length >= 4);
        const preserved = await page.evaluate(() => [...document.images].filter(image => image.complete && image.naturalWidth > 0).slice(0, 4).map(image => ({ id: image.dataset.car16Image, src: image.src })));
        const before = await page.evaluate(() => performance.now());
        const input = await drag(session);
        await page.waitForFunction(() => window.__car16Events?.filter(event => event.type === 'moving').at(-1)?.moving === false);
        await page.waitForTimeout(1100);
        const result = { name: `native-${kind}`, before, input, preserved, reading: await read(page) };
        const motion = result.reading.probe.filter(event => event.type === 'moving' && event.at >= before);
        assert(motion.some(event => event.moving), '真实触摸必须激活运动信号');
        const touchEvents = result.reading.events.filter(event => event.at >= before && event.type.startsWith('touch'));
        assert(touchEvents.every(event => event.trusted) && touchEvents.filter(event => event.type === 'touchmove').length >= 90, '须收到可信约60Hz触摸');
        assert(input.elapsed >= 1900 && input.elapsed < 2600, '输入必须约2秒发完');
        assert(result.reading.transforms.filter(event => event.at >= before).length > 10, '真实画布必须持续位移');
        const firstMoving = motion.find(event => event.moving).at;
        result.duringMotionStarts = result.reading.events.filter(event => event.type === 'http-start' && event.at > firstMoving + 100 && movingAt(result.reading.probe, event.at));
        result.duringMotionDelivery = result.reading.events.filter(event => event.type === 'image-src' && event.at > firstMoving + 100 && movingAt(result.reading.probe, event.at));
        assert.equal(result.duringMotionStarts.length, 0, '运动期间不能新启动封面IO');
        assert.equal(result.duringMotionDelivery.length, 0, '运动期间不能向DOM交付新封面');
        result.preservedAfter = await page.evaluate(original => original.map(item => { const image = document.querySelector(`img[data-car16-image="${item.id}"]`); return { ...item, connected: Boolean(image), sameSrc: image?.src === item.src }; }), preserved);
        assert(result.preservedAfter.every(item => item.connected && item.sameSrc), '已显示图片节点/src必须保留');
        const stopped = motion.filter(event => !event.moving).at(-1).at;
        const touchEnd = touchEvents.filter(event => event.type === 'touchend').at(-1).at;
        result.inertia = { touchEnd, stopped, postReleaseCanvasChanges: result.reading.transforms.filter(event => event.at > touchEnd && event.at < stopped).length };
        assert(stopped - touchEnd >= 200 && result.inertia.postReleaseCanvasChanges > 0, '必须覆盖松手后的真实惯性及200ms停稳窗口');
        result.resumed = result.reading.events.filter(event => event.at >= stopped && ['http-start', 'image-src'].includes(event.type));
        assert(result.resumed.some(event => event.type === 'image-src'), '停稳后必须恢复封面交付');
        result.batches = Object.fromEntries(['http-start', 'image-src'].map(type => {
            const frames = new Map();
            result.resumed.filter(event => event.type === type).forEach(event => frames.set(event.frame, (frames.get(event.frame) ?? 0) + 1));
            return [type, { total: [...frames.values()].reduce((a, b) => a + b, 0), maxPerFrame: Math.max(0, ...frames.values()), frames: [...frames] }];
        }));
        assert(result.batches['http-start'].maxPerFrame <= 2 && result.batches['image-src'].maxPerFrame <= 2, '停稳每帧小批补图');
        await page.screenshot({ path: `${output}/${kind}-settled.png` });
        report.runs.push(result);
        // 运动中隐藏、重新显示、离页重挂均须解除owner，不能永久堵住共享队列。
        for (const action of ['pause', 'unmount']) {
            const deliveredBefore = await page.evaluate(() => window.__car16Browser.events.filter(event => event.type === 'image-src').length);
            await drag(session, { duration: 500, moves: 30, end: false });
            await page.locator(`[data-perf-${action}]`).click();
            await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            await page.waitForFunction(() => window.__car16Events?.filter(event => event.type === 'moving').at(-1)?.moving === false);
            if (action === 'pause') await page.locator('[data-perf-pause]').click();
            else await page.locator(`[data-perf-${kind}]`).click();
            await page.locator(`[data-car-wall-canvas="${kind}"]`).waitFor();
            await page.waitForTimeout(650);
            const restored = await read(page);
            const deliveries = restored.events.filter(event => event.type === 'image-src').length - deliveredBefore;
            assert(deliveries > 0, '隐藏/离页恢复后封面队列必须继续交付');
            report.runs.push({ name: `${kind}-${action}-restore`, deliveries, reading: restored });
        }
        await page.close();
        console.log('[car16] 封面门控通过', kind, result.batches);
    }
    for (const web of [false, true]) {
        const { page, session } = await setup(`live-pages=1${web ? '&web-test=1' : ''}`);
        await page.locator('[data-perf-collection]').click();
        await page.waitForFunction(() => window.__car16Events?.some(event => event.type === 'page-request' && Number(event.offset) > 0));
        if (web) await page.evaluate(async () => { const { androidLibraryMoving } = await import('/src/stores/motionSignals.ts'); androidLibraryMoving.set(true); });
        const input = await drag(session);
        if (web) await page.evaluate(async () => { const { androidLibraryMoving } = await import('/src/stores/motionSignals.ts'); androidLibraryMoving.set(false); });
        await page.waitForFunction(() => window.__car16Events?.some(event => event.type === 'page-snapshot' && event.count === 700));
        await page.waitForTimeout(100);
        const reading = await read(page);
        const requests = reading.probe.filter(event => event.type === 'page-request');
        const movingResponses = reading.probe.filter(event => event.type === 'page-response' && event.moving);
        const movingWrites = reading.probe.filter(event => ['page-cache', 'page-snapshot'].includes(event.type) && event.moving && event.count > 150);
        assert.equal(requests[0].limit, web ? 150 : 100);
        assert(requests.slice(1).every(event => event.limit === (web ? 1000 : 200)));
        assert(movingResponses.length > 0, '须覆盖在途响应在运动期间返回');
        if (web) assert(movingWrites.length > 0, 'Web必须不受Android motion门控');
        else {
            assert.equal(movingWrites.length, 0, '运动中不得合并/写缓存');
            assert(requests.slice(1).every(event => !event.moving), '后续页须等停稳再发起');
        }
        report.runs.push({ name: web ? 'web-live-pages' : 'native-live-pages', input, requests, movingResponses, movingWrites, reading });
        await page.close();
        console.log('[car16] 真实resource门控通过', web ? 'Web' : 'Native', requests.map(event => [event.offset, event.limit]));
    }
    assert.deepEqual(report.errors, []);
    report.passed = true;
} catch (error) {
    report.failure = { message: error.message, stack: error.stack };
    report.failedPages = [];
    for (const context of browser.contexts()) for (const page of context.pages()) {
        report.failedPages.push({ url: page.url(), reading: await read(page), html: await page.locator('body').innerHTML() });
        await page.screenshot({ path: `${output}/failure.png` });
    }
    throw error;
} finally {
    fs.writeFileSync(`${output}/idle-gate.json`, JSON.stringify(report, null, 2));
    await browser.close();
    await new Promise(resolve => server.close(resolve));
}
