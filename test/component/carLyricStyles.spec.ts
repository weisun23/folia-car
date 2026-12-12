import type { Page } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { test, expect } from './fixtures';
import { BUILTIN_VISUALIZER_MODES } from '../../src/types/visualizerModes';

// 只验证隔离探针；截图来自浏览器合成器，避免 WebGL 非保留画布读回全透明造成误判。
const GPU_MODES = new Set(['sonnet', 'tempera', 'lumiere', 'hanabi', 'machi', 'nebbia', 'metaphor', 'diorama']);
const scenes = [
    { input: 'lrc', scale: '1', ai: '0', playing: '0' },
    { input: 'qrc', scale: '1', ai: '0', playing: '1' },
    { input: 'long', scale: '1.6', ai: '1', playing: '0' },
];
const framesSettled = (page: Page) => page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
});

const changedPixels = (page: Page, shown: Buffer, hidden: Buffer) => page.evaluate(async ({ shown, hidden }) => {
    const images = await Promise.all([shown, hidden].map(source => new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('探针截图解码失败'));
        image.src = `data:image/png;base64,${source}`;
    })));
    const canvas = document.createElement('canvas');
    canvas.width = images[0].width;
    canvas.height = images[0].height;
    const context = canvas.getContext('2d')!;
    context.drawImage(images[0], 0, 0);
    const before = context.getImageData(0, 0, canvas.width, canvas.height).data;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(images[1], 0, 0);
    const after = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let changed = 0;
    for (let offset = 0; offset < before.length; offset += 4) {
        const delta = Math.abs(before[offset] - after[offset]) + Math.abs(before[offset + 1] - after[offset + 1]) + Math.abs(before[offset + 2] - after[offset + 2]);
        if (delta > 36) changed += 1;
    }
    return { changed, total: canvas.width * canvas.height, fraction: changed / (canvas.width * canvas.height) };
}, { shown: shown.toString('base64'), hidden: hidden.toString('base64') });

for (const mode of BUILTIN_VISUALIZER_MODES) {
    for (const scene of scenes) {
        test(`歌词实绘 ${mode} · ${scene.input}`, async ({ page }, testInfo) => {
            test.setTimeout(90_000);
            await mkdir(testInfo.outputDir, { recursive: true });
            await page.setViewportSize({ width: 1024, height: 600 });
            const errors: string[] = [];
            page.on('pageerror', error => errors.push(error.message));
            page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
            // 没有真实歌曲、封面或外部字体请求；意外联网直接失败并留在报告里。
            await page.route('**/*', route => {
                const url = new URL(route.request().url());
                return ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || ['data:', 'blob:'].includes(url.protocol)
                    ? route.continue() : route.abort('blockedbyclient');
            });
            // 默认验证目标车机；显式 Web 对照保留暂停首帧条件，不额外触发时钟掩盖既有 waiting 状态问题。
            const query = new URLSearchParams({ probe: 'carLyricStyles', mode, ...scene, time: '3', android: process.env.CAR_LYRIC_ANDROID === '0' ? '0' : '1' });
            const base = new URL(testInfo.project.use.baseURL ?? 'http://127.0.0.1:4173/dev-probe.html');
            base.pathname = '/dev-probe.html';
            base.search = query.toString();
            await page.goto(base.href, { waitUntil: 'domcontentloaded' });
            await expect(page.locator('[data-car-lyric-probe]')).toHaveAttribute('data-ready', 'true');
            const stage = page.locator('[data-car-lyric-stage]');
            try {
                await expect(stage.locator(`[data-probe-rendered-mode="${mode}"]`)).toBeVisible();
                if (GPU_MODES.has(mode)) {
                    await expect.poll(() => page.evaluate(() => window.__carLyricStylesProbe!.snapshot().contexts.filter(context => ['webgl', 'webgl2', 'experimental-webgl', 'webgpu'].includes(context.kind) && !context.lost && context.width > 0 && context.height > 0).length)).toBeGreaterThan(0);
                }
                await page.evaluate(() => window.__carLyricStylesProbe!.pause());
                await expect.poll(() => page.evaluate(() => window.__carLyricStylesProbe!.snapshot().paused)).toBe(true);
                await framesSettled(page);
                const shown = await stage.screenshot({ animations: 'disabled' });
                const reading = await page.evaluate(() => window.__carLyricStylesProbe!.snapshot());
                await writeFile(testInfo.outputPath('shown.png'), shown);
                await writeFile(testInfo.outputPath('shown.json'), JSON.stringify({ reading, errors }, null, 2));
                await testInfo.attach('shown', { path: testInfo.outputPath('shown.png'), contentType: 'image/png' });
                await testInfo.attach('shown-status', { path: testInfo.outputPath('shown.json'), contentType: 'application/json' });
                await page.evaluate(() => window.__carLyricStylesProbe!.showText(false));
                await expect.poll(() => page.evaluate(() => window.__carLyricStylesProbe!.snapshot().showText)).toBe(false);
                // 只对已知 GlowWord 宿主等待实际退出，其他样式可保留与歌词无关的标题或装饰文字。
                if (mode === 'classic' || mode === 'partita') await expect(stage.locator('.inline-block.origin-center.relative')).toHaveCount(0);
                await framesSettled(page);
                const hidden = await stage.screenshot({ animations: 'disabled' });
                const hiddenReading = await page.evaluate(() => window.__carLyricStylesProbe!.snapshot());
                await writeFile(testInfo.outputPath('hidden.png'), hidden);
                await writeFile(testInfo.outputPath('hidden.json'), JSON.stringify({ reading: hiddenReading, errors }, null, 2));
                const pixels = await changedPixels(page, shown, hidden);
                await writeFile(testInfo.outputPath('render-evidence.json'), JSON.stringify({ reading, hiddenReading, pixels, errors }, null, 2));
                await testInfo.attach('hidden-control', { path: testInfo.outputPath('hidden.png'), contentType: 'image/png' });
                await testInfo.attach('hidden-status', { path: testInfo.outputPath('hidden.json'), contentType: 'application/json' });
                await testInfo.attach('render-evidence', { path: testInfo.outputPath('render-evidence.json'), contentType: 'application/json' });
                expect(hiddenReading.paused).toBe(true);
                expect(hiddenReading.time).toBe(reading.time);
                expect(reading.activeLineIndex).toBeGreaterThanOrEqual(0);
                expect(reading.activeText).not.toBe('');
                expect(reading.wordByWord).toBe(scene.input === 'qrc');
                expect(reading.fallbacks).toEqual([]);
                expect(reading.contextLost).toBe(0);
                expect(reading.errors).toEqual([]);
                expect(errors).toEqual([]);
                // 有画布但没有实际文本层变化仍判失败；具体字形可读性和裁切由shown图人工确认。
                expect(pixels.changed).toBeGreaterThan(100);
            } finally {
                await writeFile(testInfo.outputPath('final.png'), await stage.screenshot({ animations: 'disabled' }));
                await writeFile(testInfo.outputPath('final.json'), JSON.stringify({ reading: await page.evaluate(() => window.__carLyricStylesProbe?.snapshot()), errors }, null, 2));
                await testInfo.attach('final-stage', { path: testInfo.outputPath('final.png'), contentType: 'image/png' });
                await testInfo.attach('final-status', { path: testInfo.outputPath('final.json'), contentType: 'application/json' });
            }
        });
    }
}
