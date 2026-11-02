import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from '@playwright/test';

// car15 墙性能诊断：真实 CDP touch、无逐事件确认等待、轻量 native RAF，以及独立的 trace 样本。
// 先用 --serve 启动唯一4184；测量用 --samples 3 --trace。--compare-ref 临时交换五个已授权文件，finally恢复原文。
const arg = (name, fallback) => process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback;
const baseUrl = arg('--url', 'http://127.0.0.1:4184');
const output = arg('--output', 'release/qa/car15/touch-perf.json');
const samples = Number(arg('--samples', '3'));
const stage = arg('--stage', 'working');
const variant = arg('--variant', 'normal');
const sourceFiles = ['src/library/suites/grid/directory/GridMap.tsx', 'src/library/suites/grid/collection/GridView.tsx', 'src/library/suites/grid/shared/PolaroidCard.tsx', 'src/library/suites/grid/shared/gridCardLayout.ts', 'src/android/car.css'];
const measuredFiles = [...sourceFiles, 'src/utils/hexCardFalloff.ts', 'src/library/suites/grid/shared/hexCardTransform.ts'];
const compareRef = arg('--compare-ref', null);
const finalSources = new Map(sourceFiles.map(file => [file, fs.readFileSync(file)]));
const baselineSources = compareRef ? new Map(sourceFiles.map(file => [file, execFileSync('git', ['show', `${compareRef}:${file}`])])) : null;

if (process.argv.includes('--serve')) {
    const { createServer } = await import('vite');
    const server = await createServer({ server: { host: '127.0.0.1', port: 4184, strictPort: true, hmr: false }, optimizeDeps: { entries: ['dev/android-wall-perf.html'] } });
    await server.listen();
    console.log('[car15] 单探针 Vite 已启动 http://127.0.0.1:4184/dev/android-wall-perf.html；默认 node_modules/.vite 缓存');
    const close = async () => { await server.close(); process.exit(0); };
    process.on('SIGINT', close);
    process.on('SIGTERM', close);
    await new Promise(() => {});
}

fs.mkdirSync(path.dirname(output), { recursive: true });
const browser = await chromium.launch({ executablePath: arg('--browser', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'), headless: true });
const report = { conditions: { stage, variant, reactProfiler: process.argv.includes('--react-profile'), viewport: '1024x600', cpuThrottle: 4, items: 3000, frameSetting: 30, input: 'CDP touchStart + 120 touchMove / 2000ms + touchEnd；send 异步发出，末尾 Promise.all', cache: '固定内联256px SVG；每墙先解码并完整触摸预热一次', browser: browser.version(), note: '桌面 Chromium 开发模式相对诊断；native RAF 间隔不等于 Android 真机或实际呈现 FPS；trace 为单独样本' }, sourceHashes: Object.fromEntries(measuredFiles.filter(file => fs.existsSync(file)).map(file => [file, createHash('sha256').update(fs.readFileSync(file)).digest('hex')])), errors: [], runs: [], diagnostics: [] };
const save = () => fs.writeFileSync(output, JSON.stringify(report, null, 2));

// 只按绝对时间排队输入，不等待 CDP 每次确认，避免输入驱动本身降至 16–25Hz。
async function touchDrag(session, point) {
    const pending = [];
    const sentAt = [];
    const started = performance.now();
    const send = (type, x, y) => {
        sentAt.push({ type, atMs: performance.now() - started });
        pending.push(session.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1, radiusX: 1, radiusY: 1, force: 1 }] }));
    };
    send('touchStart', point.x, point.y);
    const corners = [[0, 0], [-160, 0], [-160, -110], [0, -110], [0, 0]];
    for (let index = 1; index <= 120; index++) {
        const wait = index * 2000 / 120 - (performance.now() - started);
        if (wait > 0) await delay(wait);
        const segment = Math.min(3, Math.floor((index - 1) / 30));
        const progress = (index - segment * 30) / 30;
        const start = corners[segment], end = corners[segment + 1];
        send('touchMove', point.x + start[0] + (end[0] - start[0]) * progress, point.y + start[1] + (end[1] - start[1]) * progress);
    }
    send('touchEnd');
    const dispatchElapsedMs = performance.now() - started;
    let timeout;
    try {
        await Promise.race([Promise.all(pending), new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('触摸 CDP 确认超过15秒')), 15000); })]);
    } finally { clearTimeout(timeout); }
    return { sentCount: sentAt.length, sentTouchMoves: 120, dispatchElapsedMs, confirmedElapsedMs: performance.now() - started, sentAt };
}

async function beginReading(page, kind) {
    return page.evaluate(kind => {
        const canvas = document.querySelector(`[data-car-wall-canvas="${kind}"]`);
        const sampleCard = canvas.querySelector('[data-grid-map-item-id],[data-folia-grid-item-id]');
        const nativeRaf = window.__foliaNativeRequestAnimationFrame ?? window.requestAnimationFrame;
        const reading = { running: true, frames: [], events: [], transforms: [], cardStyles: [], startedAt: performance.now() };
        if (new URLSearchParams(window.location.search).has('react-profile')) window.__car15ReactProfile = { running: true, commits: [] };
        let previous = 0, lastTransform = '';
        const listener = event => reading.events.push({ type: event.type, trusted: event.isTrusted, pointerType: event.pointerType, atMs: performance.now() - reading.startedAt, eventTimeStamp: event.timeStamp });
        const types = ['touchstart', 'touchmove', 'touchend', 'touchcancel', 'pointerdown', 'pointermove', 'pointerup', 'pointercancel'];
        for (const type of types) document.addEventListener(type, listener, { capture: true, passive: true });
        reading.stop = () => { reading.running = false; for (const type of types) document.removeEventListener(type, listener, true); };
        const tick = now => {
            if (!reading.running) return;
            if (previous) reading.frames.push({ atMs: now - reading.startedAt, intervalMs: now - previous });
            previous = now;
            const transform = canvas.style.transform;
            if (transform !== lastTransform) { reading.transforms.push({ atMs: now - reading.startedAt, transform }); lastTransform = transform; }
            if (window.__car15ReactProfile && sampleCard?.isConnected) {
                const cardStyle = { atMs: now - reading.startedAt, transform: sampleCard.style.transform, opacity: sampleCard.style.opacity, playOpacity: sampleCard.style.getPropertyValue('--play-opacity'), playScale: sampleCard.style.getPropertyValue('--play-scale') };
                reading.cardStyles.push(cardStyle);
            }
            nativeRaf(tick);
        };
        nativeRaf(tick);
        window.__car15Reading = reading;
    }, kind);
}

async function finishTrace(session, tracePath) {
    const completed = new Promise(resolve => session.once('Tracing.tracingComplete', resolve));
    await session.send('Tracing.end');
    const { stream } = await completed;
    const chunks = [];
    for (;;) {
        const part = await session.send('IO.read', { handle: stream });
        chunks.push(part.base64Encoded ? Buffer.from(part.data, 'base64') : Buffer.from(part.data));
        if (part.eof) break;
    }
    await session.send('IO.close', { handle: stream });
    const raw = Buffer.concat(chunks);
    fs.writeFileSync(tracePath, raw);
    const trace = JSON.parse(raw);
    const events = {};
    for (const event of trace.traceEvents) {
        if (!event.dur) continue;
        const summary = events[event.name] ??= { count: 0, inclusiveMs: 0, maxMs: 0 };
        summary.count++;
        summary.inclusiveMs += event.dur / 1000;
        summary.maxMs = Math.max(summary.maxMs, event.dur / 1000);
    }
    return { path: tracePath, events, note: '各事件 inclusive 耗时存在嵌套，不可相加；RasterTask 可能跨线程并行' };
}

try {
    const page = await browser.newPage({ viewport: { width: 1024, height: 600 }, deviceScaleFactor: 1, hasTouch: true, serviceWorkers: 'block' });
    const pendingRequests = new Set();
    page.on('request', request => pendingRequests.add(request.url()));
    page.on('requestfinished', request => pendingRequests.delete(request.url()));
    page.on('requestfailed', request => { pendingRequests.delete(request.url()); console.error('[car15] 请求失败', request.url(), request.failure()?.errorText); });
    page.on('pageerror', error => { report.errors.push(error.message); console.error('[car15] 页面异常', error.message); });
    const session = await page.context().newCDPSession(page);
    await session.send('Performance.enable');
    await session.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    page.setDefaultTimeout(30000);
    for (const sourceStage of compareRef ? ['before', 'after'] : [stage]) {
    if (compareRef) {
        for (const file of sourceFiles) fs.writeFileSync(file, (sourceStage === 'before' ? baselineSources : finalSources).get(file));
        await delay(500);
    }
    (report.sourceStages ??= []).push({ stage: sourceStage, sourceHashes: Object.fromEntries(measuredFiles.map(file => [file, createHash('sha256').update(fs.readFileSync(file)).digest('hex')])) });
    for (const activeVariant of sourceStage === 'before' ? [variant] : arg('--variants', variant).split(',')) {
    await session.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const query = new URLSearchParams();
    if (process.argv.includes('--long-names')) query.set('long', '1');
    if (process.argv.includes('--react-profile')) query.set('react-profile', '1');
    const url = `${baseUrl}/dev/android-wall-perf.html${query.size ? `?${query}` : ''}`;
    console.log('[car15] 导航', sourceStage, activeVariant, url);
    try {
        await page.goto(url, { waitUntil: 'commit', timeout: 30000 });
        await page.waitForSelector('[data-car-wall-canvas="directory"]', { timeout: 45000, state: 'attached' });
        console.log('[car15] 探针已挂载');
    } catch (error) {
        report.firstPendingUrl = pendingRequests.values().next().value;
        console.error('[car15] 首个未完成 URL', report.firstPendingUrl ?? url);
        throw error;
    }
    if (['no-effects', 'combined'].includes(activeVariant)) await page.addStyleTag({ content: '[data-car-wall-canvas] * { backdrop-filter:none !important; -webkit-backdrop-filter:none !important; box-shadow:none !important; }' });
    if (['composite', 'combined'].includes(activeVariant)) await page.addStyleTag({ content: '[data-car-wall-canvas] { will-change:transform !important; }' });
    for (const kind of arg('--kind', 'both') === 'both' ? ['directory', 'collection'] : [arg('--kind', 'both')]) {
        await session.send('Emulation.setCPUThrottlingRate', { rate: 1 });
        await page.locator(`[data-perf-${kind}]`).click();
        console.log('[car15] 切换墙', kind);
        const canvas = page.locator(`[data-car-wall-canvas="${kind}"]`);
        await canvas.waitFor({ state: 'attached' });
        await page.waitForTimeout(1800);
        const imageWarmup = await page.evaluate(async () => {
            const source = [...document.images].find(image => image.currentSrc.startsWith('data:image/svg+xml'))?.currentSrc;
            if (!source) throw new Error('未找到固定 SVG 封面');
            const image = new Image();
            image.loading = 'eager';
            image.src = source;
            let timeout;
            try {
                await Promise.race([image.decode(), new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('固定封面解码超过10秒')), 10000); })]);
            } finally { clearTimeout(timeout); }
            return { total: document.images.length, loaded: [...document.images].filter(image => image.complete && image.naturalWidth > 0).length, fixedCoverDecoded: true };
        });
        console.log('[car15] 封面已预热', kind);
        await session.send('Emulation.setCPUThrottlingRate', { rate: 4 });
        const point = { x: 540, y: 410 };
        await touchDrag(session, point);
        console.log('[car15] 触摸预热完成', kind);
        await page.waitForTimeout(500);
        if (activeVariant === 'no-button-vars') await page.evaluate(() => {
            if (window.__car15ButtonVars) return;
            const reading = window.__car15ButtonVars = { attempted: 0, skipped: 0, initialWrites: 0, examples: [] };
            const originalSetProperty = CSSStyleDeclaration.prototype.setProperty;
            CSSStyleDeclaration.prototype.setProperty = function(property, value, priority) {
                if (property.startsWith('--play-') || property.startsWith('--queue-')) {
                    reading.attempted++;
                    const initialValue = this.getPropertyValue(property);
                    if (initialValue) {
                        reading.skipped++;
                        if (reading.examples.length < 8) reading.examples.push({ property, preserved: initialValue, skipped: value });
                        return;
                    }
                    reading.initialWrites++;
                }
                return originalSetProperty.call(this, property, value, priority);
            };
        });
        const diagnostic = await page.evaluate(kind => {
            const canvas = document.querySelector(`[data-car-wall-canvas="${kind}"]`);
            const cards = [...canvas.querySelectorAll('[data-grid-map-item-id],[data-folia-grid-item-id]')];
            const properties = ['transform', 'opacity', 'zIndex', 'willChange', 'backdropFilter', 'boxShadow'];
            const describe = element => ({ tag: element.tagName, className: element.className, style: element.getAttribute('style'), computed: Object.fromEntries(properties.map(key => [key, getComputedStyle(element)[key]])) });
            const viewport = canvas.parentElement.getBoundingClientRect();
            const visibleCards = cards.filter(card => { const box = card.getBoundingClientRect(); return box.width > 0 && box.right > viewport.left && box.left < viewport.right && box.bottom > viewport.top && box.top < viewport.bottom; });
            return { kind, cardCount: cards.length, visibleCardCount: visibleCards.length, canvas: describe(canvas), sampleCard: cards[0] ? describe(cards[0]) : null, sampleCardBody: cards[0]?.querySelector('.theme-polaroid-card') ? describe(cards[0].querySelector('.theme-polaroid-card')) : null };
        }, kind);
        let layers = [];
        const layerListener = event => { if (event.layers) layers = event.layers; };
        session.on('LayerTree.layerTreeDidChange', layerListener);
        await session.send('LayerTree.enable');
        await page.waitForTimeout(200);
        const layerSummary = { count: layers.length, drawsContent: layers.filter(layer => layer.drawsContent).length, sample: [] };
        for (const layer of layers.filter(layer => layer.drawsContent).slice(0, 8)) layerSummary.sample.push({ width: layer.width, height: layer.height, paintCount: layer.paintCount, ...(await session.send('LayerTree.compositingReasons', { layerId: layer.layerId })) });
        await session.send('LayerTree.disable');
        session.off('LayerTree.layerTreeDidChange', layerListener);
        report.diagnostics.push({ stage: sourceStage, variant: activeVariant, ...diagnostic, imageWarmup, layers: layerSummary });
        const total = samples + (process.argv.includes('--trace') ? 1 : 0);
        for (let run = 0; run < total; run++) {
            const tracing = run >= samples;
            if (tracing) await session.send('Tracing.start', { categories: 'devtools.timeline,v8.execute,blink,cc,gpu,disabled-by-default-devtools.timeline,disabled-by-default-v8.cpu_profiler', transferMode: 'ReturnAsStream' });
            await beginReading(page, kind);
            const buttonVarsBefore = await page.evaluate(() => window.__car15ButtonVars ? { ...window.__car15ButtonVars } : null);
            const before = (await session.send('Performance.getMetrics')).metrics;
            const input = await touchDrag(session, point);
            await page.waitForTimeout(200);
            const after = (await session.send('Performance.getMetrics')).metrics;
            const reading = await page.evaluate(() => {
                const reading = window.__car15Reading;
                reading.stop();
                if (window.__car15ReactProfile) window.__car15ReactProfile.running = false;
                const positions = reading.transforms.map(entry => new DOMMatrixReadOnly(entry.transform === 'none' ? '' : entry.transform));
                const xs = positions.map(position => position.m41), ys = positions.map(position => position.m42);
                const motion = { xSpan: Math.max(...xs) - Math.min(...xs), ySpan: Math.max(...ys) - Math.min(...ys) };
                return { frames: reading.frames, events: reading.events, transforms: reading.transforms, cardStyles: reading.cardStyles, reactCommits: window.__car15ReactProfile?.commits ?? null, motion, elapsedMs: performance.now() - reading.startedAt, buttonVars: window.__car15ButtonVars ? { ...window.__car15ButtonVars } : null };
            });
            const interval = reading.frames.map(frame => frame.intervalMs).sort((a, b) => a - b);
            const metrics = {};
            for (const name of ['TaskDuration', 'ScriptDuration', 'LayoutDuration', 'RecalcStyleDuration', 'LayoutCount', 'RecalcStyleCount']) {
                const difference = after.find(metric => metric.name === name).value - before.find(metric => metric.name === name).value;
                metrics[name + (name.endsWith('Duration') ? 'Ms' : '')] = difference * (name.endsWith('Duration') ? 1000 : 1);
            }
            const received = Object.fromEntries(['touchstart', 'touchmove', 'touchend', 'touchcancel', 'pointerdown', 'pointermove', 'pointerup', 'pointercancel'].map(type => [type, reading.events.filter(event => event.type === type).length]));
            const result = { stage: sourceStage, variant: activeVariant, kind, run, tracing, ...metrics, input, received, allTrusted: reading.events.every(event => event.trusted), canvasChanges: reading.transforms.length, nativeFrames: interval.length, nativeRafIntervalP50: interval[Math.floor(interval.length * .5)], nativeRafIntervalP95: interval[Math.floor(interval.length * .95)], nativeRafOver33ms: interval.filter(value => value > 33.4).length, reading };
            if (reading.buttonVars) result.buttonVariableWrites = Object.fromEntries(['attempted', 'skipped', 'initialWrites'].map(key => [key, reading.buttonVars[key] - buttonVarsBefore[key]]));
            if (tracing) result.trace = await finishTrace(session, output.replace(/\.json$/, `-${sourceStage}-${activeVariant}-${kind}-trace.json`));
            report.runs.push(result);
            save();
            console.log('[car15] 样本', JSON.stringify({ stage: sourceStage, variant: activeVariant, kind, run, tracing, ...metrics, dispatchElapsedMs: input.dispatchElapsedMs, confirmedElapsedMs: input.confirmedElapsedMs, received, allTrusted: result.allTrusted, canvasChanges: result.canvasChanges, nativeFrames: result.nativeFrames, nativeRafIntervalP95: result.nativeRafIntervalP95 }));
            assert.equal(result.allTrusted, true, '必须由浏览器产生可信触摸事件');
            assert(received.touchstart === 1 && received.touchmove > 0 && received.touchend === 1, '必须收到完整 touch 序列');
            assert(result.canvasChanges > 5, '真实触摸必须实际移动画布');
            assert(reading.motion.xSpan >= 140 && reading.motion.ySpan >= 90, '画布必须走完同等四向位移，不得因少移动得到性能改善');
            assert(input.dispatchElapsedMs > 1900 && input.dispatchElapsedMs < 2400, '120 次输入应在约2秒发完');
            assert(diagnostic.cardCount > 0 && diagnostic.cardCount < 150, '虚拟化范围异常');
            await page.waitForTimeout(500);
        }
        await page.screenshot({ path: output.replace(/\.json$/, `-${sourceStage}-${activeVariant}-${kind}.png`) });
    }
    }
    }
    assert.equal(report.errors.length, 0, report.errors.join('\n'));
} finally {
    if (compareRef) for (const file of sourceFiles) fs.writeFileSync(file, finalSources.get(file));
    save();
    await browser.close();
}
