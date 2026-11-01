import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

// 用全新浏览器数据验证真实封面 hook、IndexedDB、OPFS 与 HTTP 次数；不启动应用或读取个人配置。
const root = fileURLToPath(new URL('../../', import.meta.url));
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || (existsSync(edge) ? edge : undefined);
const bundle = await build({
    stdin: {
        resolveDir: root,
        contents: `
            import { createElement, Fragment } from 'react';
            import { createRoot } from 'react-dom/client';
            import { useAndroidCachedCover } from './src/hooks/useAndroidCachedCover';
            import { appDatabase } from './src/services/appDatabase';
            const root = createRoot(document.getElementById('root'));
            const Card = ({ cover, id, paused }) => createElement('img', { 'data-cover': id, src: useAndroidCachedCover(cover, true, undefined, paused) });
            window.coverProbe = {
                db: appDatabase,
                render: (epoch, count = 4, paused = false) => root.render(createElement(Fragment, null,
                    ...Array.from({ length: count }, (_, id) => createElement(Card, {
                        key: epoch + ':' + id, id, paused, cover: location.origin + '/cover/' + (id % 2) + '.png',
                    })), createElement('span', { 'data-paused': paused }))),
                unmount: () => root.render(null),
            };
        `,
    },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    // 本专项只验图片缓存；沿用中文词条加载 hook 的设置 store，无需执行 Vite 的繁体生成插件。
    alias: { 'virtual:folia-locale-zh-TW': fileURLToPath(new URL('../../src/i18n/locales/zh-CN.ts', import.meta.url)) },
    define: { __BUILD_KIND__: '"official"', __BUILD_HOST__: '""', 'import.meta.env': '{}' },
});
const downloads = new Map();
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
const server = createServer((request, response) => {
    if (request.url === '/probe.js') {
        response.setHeader('Content-Type', 'text/javascript');
        response.end(bundle.outputFiles[0].contents);
    } else if (/^\/cover\/\d\.png$/.test(request.url)) {
        downloads.set(request.url, (downloads.get(request.url) ?? 0) + 1);
        response.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
        response.end(png);
    } else {
        response.end('<!doctype html><div id="root"></div><script type="module" src="/probe.js"></script>');
    }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const address = `http://127.0.0.1:${server.address().port}`;
let browser;
const report = [];
try {
    browser = await chromium.launch({ executablePath, headless: true });
    for (const opfs of [true, false]) {
        downloads.clear();
        const context = await browser.newContext({ serviceWorkers: 'block' });
        try {
            if (!opfs) await context.addInitScript(() => Object.defineProperty(navigator.storage, 'getDirectory', { value: undefined }));
            const page = await context.newPage();
            const errors = [];
            page.on('pageerror', error => errors.push(error.message));
            page.on('console', message => { if (['error', 'warning'].includes(message.type())) errors.push(message.text()); });
            await page.goto(address);
            await page.waitForFunction(() => window.coverProbe);
            for (let round = 0; round < 8; round += 1) {
                await page.evaluate(() => window.coverProbe.unmount());
                await page.waitForFunction(() => document.querySelectorAll('img').length === 0);
                await page.evaluate(round => window.coverProbe.render(round), round);
                await page.waitForFunction(() => {
                    const images = [...document.querySelectorAll('img')];
                    return images.length === 4 && images.every(image => image.src.startsWith('blob:') && image.complete && image.naturalWidth === 1);
                });
                const urls = await page.locator('img').evaluateAll(images => images.map(image => image.src));
                assert.equal(new Set(urls).size, 4, '同封面卡片必须持有独立 URL，卸载互不影响');
                await page.evaluate(round => {
                    window.coverProbe.images = [...document.querySelectorAll('img')];
                    window.coverProbe.render(round, 4, true);
                }, round);
                await page.waitForFunction(() => document.querySelector('[data-paused="true"]'));
                assert.deepEqual(await page.locator('img').evaluateAll(images => images.map(image => image.src)), urls, '隐藏页面必须保留图片 src');
                await page.evaluate(round => window.coverProbe.render(round), round);
                await page.waitForFunction(() => document.querySelector('[data-paused="false"]'));
                assert(await page.evaluate(() => [...document.querySelectorAll('img')].every((image, index) => image === window.coverProbe.images[index])), '返回页面必须保留原图片节点');
                assert.deepEqual(await page.locator('img').evaluateAll(images => images.map(image => image.src)), urls, '返回页面必须复用已加载 src');
                assert.deepEqual([...downloads.values()], [1, 1], '已加载位置重复挂载不得再下载');
            }
            // 全页面重载后再次读取，排除仅在内存中复用下载 Promise 或 Blob 的假命中。
            await page.reload();
            await page.waitForFunction(() => window.coverProbe);
            await page.evaluate(() => window.coverProbe.render('reload'));
            await page.waitForFunction(() => [...document.querySelectorAll('img')].length === 4 && [...document.querySelectorAll('img')].every(image => image.complete && image.naturalWidth === 1));
            assert.deepEqual([...downloads.values()], [1, 1], '页面重载后必须命中持久缓存');
            const stored = await page.evaluate(async () => (await window.coverProbe.db.media_cache.toArray()).map(entry => ({
                key: entry.key, backend: entry.data instanceof Blob ? 'indexeddb-blob' : entry.data.backend, mimeType: entry.data.type || entry.data.mimeType,
            })));
            assert.equal(stored.length, 2);
            assert(stored.every(entry => entry.backend === (opfs ? 'opfs' : 'indexeddb-blob') && entry.mimeType === 'image/png'));
            assert.deepEqual(errors, [], '验证页面不应出现缓存写入失败或异常');
            report.push({ opfs, remountRounds: 8, reload: true, downloads: Object.fromEntries(downloads), stored });
        } finally {
            await context.close();
        }
    }
    console.log(JSON.stringify({ passed: true, cases: report }, null, 2));
} finally {
    await browser?.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
}
