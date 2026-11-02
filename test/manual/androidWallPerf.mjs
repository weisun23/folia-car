import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from '@playwright/test';

// 桌面 Chromium 的相对回归测量，不代表 Android 真机帧率；前后必须使用同一命令与浏览器。
const arg = (name, fallback) => process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback;
const output = arg('--output', 'release/qa/car14/wall-perf.json');
const compareRef = arg('--compare-ref', null);
const samples = Number(arg('--samples', '3'));
const layoutOnly = process.argv.includes('--layout-only');
// --compare-ref 会暂时替换两个独占源码文件；必须串行运行，并由 finally 恢复调用前的原文。
const ownedFiles = ['src/library/suites/grid/directory/GridMap.tsx', 'src/library/suites/grid/collection/GridView.tsx'];
const finalSources = new Map(ownedFiles.map(file => [file, fs.readFileSync(file)]));
const baselineSources = compareRef ? new Map(ownedFiles.map(file => [file, execFileSync('git', ['show', `${compareRef}:${file}`])])) : null;
const browser = await chromium.launch({ executablePath: arg('--browser', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'), headless: true });
try {
const page = await browser.newPage({ viewport: { width: 1024, height: 600 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
const errors = [];
page.on('pageerror', error => { errors.push(error.message); console.error(error.message); });
page.on('console', event => { if (event.type() === 'error') console.error(event.text().slice(0, 500)); });
page.on('requestfailed', request => console.error('请求失败', request.url(), request.failure()));
page.setDefaultTimeout(90000);
const session = await page.context().newCDPSession(page);
await session.send('Performance.enable');
console.log('CDP已连接');
for (const stage of compareRef ? ['before', 'after'] : ['single']) {
if (compareRef) for (const file of ownedFiles) fs.writeFileSync(file, (stage === 'before' ? baselineSources : finalSources).get(file));
const stageOutput = compareRef ? output.replace(/\.json$/, '') + `-${stage}.json` : output;
fs.mkdirSync(path.dirname(stageOutput), { recursive: true });
await session.send('Emulation.setCPUThrottlingRate', { rate: 1 });
await page.goto(`${arg('--url', 'http://127.0.0.1:4173')}/dev/android-wall-perf.html${process.argv.includes('--long-names') ? '?long=1' : ''}`, { waitUntil: 'commit', timeout: 90000 });
console.log('探针入口已导航', stage);
const report = { conditions: { stage, compareRef, viewport: '1024x600', cpuThrottle: 4, items: 3000, samples: layoutOnly ? 0 : samples, layoutOnly, longNames: process.argv.includes('--long-names'), browser: browser.version(), cache: layoutOnly ? '固定内联256px SVG，静置1800ms后仅记录几何' : `固定内联256px SVG，每墙拖动预热一次后测${samples}次`, frameSetting: 30, note: '开发模式/桌面节流，仅作相对证据，不是真机FPS' }, errors, runs: [], layouts: [] };
for (const kind of ['directory', 'collection']) {
    await page.waitForFunction(kind => document.querySelector(`[data-perf-${kind}]`), kind);
    await page.evaluate(kind => document.querySelector(`[data-perf-${kind}]`).click(), kind);
    console.log('切换墙', kind);
    const canvas = page.locator(`[data-car-wall-canvas="${kind}"]`);
    await page.waitForFunction(kind => document.querySelector(`[data-car-wall-canvas="${kind}"]`), kind);
    console.log('墙已挂载', kind);
    await page.waitForTimeout(1800);
    await session.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const drag = async () => {
        const box = await canvas.boundingBox();
        const x = box.x + box.width / 2, y = box.y + box.height / 2 + 70;
        await page.mouse.move(x, y); await page.mouse.down();
        let current = { dx: 0, dy: 0 };
        for (const [dx, dy] of [[-160, 0], [-160, -110], [0, -110], [0, 0]]) {
            const start = performance.now();
            for (let n = 1; n <= 25; n++) {
                await page.mouse.move(x + current.dx + (dx - current.dx) * n / 25, y + current.dy + (dy - current.dy) * n / 25);
                const left = n * 20 - (performance.now() - start);
                if (left > 0) await page.waitForTimeout(left);
            }
            current = { dx, dy };
        }
        await page.mouse.up();
        await page.waitForTimeout(350);
    };
    if (!layoutOnly) await drag();
    for (let run = 0; run < (layoutOnly ? 0 : samples); run++) {
        await page.evaluate(() => {
            const canvas = document.querySelector('[data-car-wall-canvas]');
            const selector = '[data-grid-map-item-id],[data-folia-grid-item-id]';
            const reading = window.__wallReading = { styles: 0, cardStyles: 0, frames: [], parentMoves: 0, staleCardFrames: 0, cardFrames: 0, running: true, maxCards: 0, lastParent: '', lastCards: '' };
            const observer = new MutationObserver(records => {
                reading.styles += records.length;
                reading.cardStyles += records.filter(record => record.target.matches(selector)).length;
            });
            observer.observe(canvas, { subtree: true, attributes: true, attributeFilter: ['style'] });
            const raf = window.__foliaNativeRequestAnimationFrame ?? requestAnimationFrame;
            let previous = performance.now();
            const tick = now => {
                if (!reading.running) { observer.disconnect(); return; }
                reading.frames.push(now - previous); previous = now;
                const cards = [...canvas.querySelectorAll(selector)];
                reading.maxCards = Math.max(reading.maxCards, cards.length);
                const parent = canvas.style.transform;
                const cardStyles = cards.map(card => card.style.transform).join('|');
                const moved = parent !== reading.lastParent;
                const changed = cardStyles !== reading.lastCards;
                if (moved) { reading.parentMoves++; if (!changed) reading.staleCardFrames++; }
                if (changed) reading.cardFrames++;
                reading.lastParent = parent; reading.lastCards = cardStyles;
                raf(tick);
            };
            raf(tick);
        });
        const before = (await session.send('Performance.getMetrics')).metrics;
        const startedAt = performance.now();
        await drag();
        const after = (await session.send('Performance.getMetrics')).metrics;
        const reading = await page.evaluate(() => { window.__wallReading.running = false; return window.__wallReading; });
        const timings = {};
        for (const name of ['TaskDuration', 'ScriptDuration', 'LayoutDuration', 'RecalcStyleDuration']) timings[name + 'Ms'] = 1000 * (after.find(value => value.name === name).value - before.find(value => value.name === name).value);
        const sorted = reading.frames.sort((a, b) => a - b);
        const result = { kind, run, elapsedMs: performance.now() - startedAt, canvas: await canvas.boundingBox(), ...timings, cardStyleWrites: reading.cardStyles, styleWrites: reading.styles, maxCards: reading.maxCards, nativeFrames: sorted.length, frameP95: sorted[Math.floor(sorted.length * .95)], parentMoves: reading.parentMoves, staleCardFrames: reading.staleCardFrames, cardFrames: reading.cardFrames };
        report.runs.push(result); console.log(JSON.stringify(result));
        fs.writeFileSync(stageOutput, JSON.stringify(report, null, 2));
        assert(reading.maxCards > 0 && reading.maxCards < 150);
    }
    report.layouts.push(await page.evaluate(kind => {
        const canvas = document.querySelector(`[data-car-wall-canvas="${kind}"]`);
        const viewport = canvas.parentElement.getBoundingClientRect();
        const cards = [...canvas.querySelectorAll('.theme-polaroid-card')].map(card => {
            const rect = card.getBoundingClientRect();
            return { id: card.parentElement.closest('[data-grid-map-item-id],[data-folia-grid-item-id]')?.getAttribute('data-grid-map-item-id') ?? card.parentElement.closest('[data-folia-grid-item-id]')?.getAttribute('data-folia-grid-item-id'), rect: rect.toJSON(), width: card.offsetWidth, height: card.offsetHeight, photo: card.querySelector('.aspect-square')?.getBoundingClientRect().toJSON() };
        }).filter(card => card.rect.width > 0 && card.rect.x < viewport.right && card.rect.x + card.rect.width > viewport.x && card.rect.y < viewport.bottom && card.rect.y + card.rect.height > viewport.y);
        const overlaps = [];
        for (let i = 0; i < cards.length; i++) for (let j = i + 1; j < cards.length; j++) {
            const a = cards[i].rect, b = cards[j].rect;
            const width = Math.min(a.right, b.right, viewport.right) - Math.max(a.left, b.left, viewport.left);
            const height = Math.min(a.bottom, b.bottom, viewport.bottom) - Math.max(a.top, b.top, viewport.top);
            if (width > 1 && height > 1) overlaps.push({ ids: [cards[i].id, cards[j].id], area: width * height });
        }
        return { kind, cards, overlaps };
    }, kind));
    await page.screenshot({ path: stageOutput.replace(/\.json$/, '') + `-${kind}.png` });
}
fs.writeFileSync(stageOutput, JSON.stringify(report, null, 2));
assert.equal(errors.length, 0, errors.join('\n'));
if (process.argv.includes('--assert-sync') && stage !== 'before') assert(report.runs.every(run => run.staleCardFrames / run.parentMoves < .1), '卡片必须和父层在同帧更新');
}
} finally {
    if (compareRef) for (const file of ownedFiles) fs.writeFileSync(file, finalSources.get(file));
    await browser.close();
}
