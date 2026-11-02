import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

// 单探针真实几何：长中英文覆盖所有标签，不用“相交没有增加”代替零相交验收。
const output = path.resolve('release/qa/car15/geometry');
fs.mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const page = await browser.newPage({ serviceWorkers: 'block' });
const errors = [];
const report = { conditions: 'Android真实组件与降层CSS、3000项、全部长标签、静止和实际拖动后；桌面浏览器不代表真机FPS', cases: [], errors, passed: false };
page.on('pageerror', error => errors.push(error.message));
page.setDefaultTimeout(30000);
try {
    await page.goto('http://127.0.0.1:4184/dev/android-wall-perf.html?long=1', { waitUntil: 'commit' });
    await page.waitForSelector('[data-car-wall-canvas]');
    const choose = async (kind, full, square, minScale) => {
        await page.evaluate(async ({ kind, full, square, minScale }) => {
            const entry = '/src/stores/useGridViewSettingsStore.ts';
            const { useGridViewSettingsStore } = await import(entry);
            const store = useGridViewSettingsStore.getState();
            store.handleToggleGridViewFullBleedCover(full);
            store.handleToggleGridViewSquareCards(square);
            store.handleSetGridViewMinCardScale(minScale);
            document.querySelector(`[data-perf-${kind}]`).click();
        }, { kind, full, square, minScale });
        await page.waitForSelector(`[data-car-wall-canvas="${kind}"]`);
        await page.waitForTimeout(450);
    };
    const inspect = async () => page.evaluate(() => {
        const canvas = document.querySelector('[data-car-wall-canvas]');
        const cards = [...canvas.querySelectorAll('.theme-polaroid-card')].map(card => {
            const rect = card.getBoundingClientRect();
            const photo = card.querySelector('.aspect-square');
            const photoRect = photo?.getBoundingClientRect();
            return { rect: rect.toJSON(), photo: photoRect?.toJSON(), text: card.textContent.slice(0, 50) };
        }).filter(card => card.rect.width > 1 && card.rect.height > 1);
        let minGap = Infinity;
        const intersections = [];
        for (let first = 0; first < cards.length; first++) for (let second = first + 1; second < cards.length; second++) {
            const a = cards[first].rect, b = cards[second].rect;
            const gapX = Math.max(a.left, b.left) - Math.min(a.right, b.right);
            const gapY = Math.max(a.top, b.top) - Math.min(a.bottom, b.bottom);
            const gap = Math.max(gapX, gapY);
            minGap = Math.min(minGap, gap);
            if (gap < -.1) intersections.push({ first, second, gapX, gapY });
        }
        return { cards: cards.length, mounted: canvas.querySelectorAll('[data-grid-map-item-id],[data-folia-grid-item-id]').length, transform: canvas.style.transform, minGap: Number.isFinite(minGap) ? minGap : null, intersections, cardSizes: cards.map(card => ({ width: card.rect.width, height: card.rect.height })), photos: cards.filter(card => card.photo).map(card => ({ width: card.photo.width, height: card.photo.height })) };
    });
    for (const viewport of [{ width: 360, height: 800 }, { width: 720, height: 1280 }, { width: 1280, height: 720 }, { width: 1280, height: 400 }]) {
        await page.setViewportSize(viewport);
        const variants = [{ kind: 'directory', label: 'directory', full: false, square: false, minScale: .45 }];
        for (const [label, full, square] of [['polaroid', false, false], ['full', true, false], ['square', true, true]]) {
            for (const minScale of [.2, .45, 1.1]) variants.push({ kind: 'collection', label, full, square, minScale });
        }
        for (const variant of variants) {
            await choose(variant.kind, variant.full, variant.square, variant.minScale);
            const before = await inspect();
            assert(before.cards > 0 && before.mounted < 150, '没有真实视口卡片或已全量挂载');
            assert.equal(before.intersections.length, 0, '静止卡片相交');
            assert(before.minGap === null || before.minGap >= 5.8, '静止卡片未留安全间隙');
            for (const photo of before.photos) assert(Math.abs(photo.width - photo.height) < 1, '方封面变形');
            if (variant.square) for (const card of before.cardSizes) assert(Math.abs(card.width - card.height) < 1, '平方卡变形');
            const canvas = page.locator(`[data-car-wall-canvas="${variant.kind}"]`);
            const point = await canvas.evaluate(element => {
                // 画布本身会平移，触摸坐标必须取静止视口，并避开正常不接管拖动的链接和按钮。
                const box = element.parentElement.getBoundingClientRect();
                for (const ratioY of [.5, .3, .7]) for (const ratioX of [.5, .3, .7]) {
                    const x = box.x + box.width * ratioX, y = box.y + box.height * ratioY;
                    const target = document.elementFromPoint(x, y);
                    if (element.contains(target) && !target.closest('button,a,input,textarea,select')) return { x, y };
                }
                throw Error('未找到真实可拖动区域');
            });
            const cdp = await page.context().newCDPSession(page);
            const { x, y } = point;
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
            for (let index = 1; index <= 12; index++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - index * 7, y: y - index * 4 }] });
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            await cdp.detach();
            await page.waitForTimeout(500);
            const after = await inspect();
            assert.notEqual(after.transform, before.transform, '触摸未实际移动画布，不能当作拖动后验收');
            assert.equal(after.intersections.length, 0, '拖动后卡片相交');
            assert(after.minGap === null || after.minGap >= 5.8, '拖动后卡片未留安全间隙');
            const entry = { viewport, ...variant, before, after };
            report.cases.push(entry);
            fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
            if (variant.minScale === .45) await page.screenshot({ path: path.join(output, `${viewport.width}x${viewport.height}-${variant.label}.png`) });
            console.log(JSON.stringify({ viewport, variant: variant.label, minScale: variant.minScale, cards: after.cards, gap: after.minGap }));
        }
    }
    assert.equal(errors.length, 0, errors.join('\n'));
    report.passed = true;
} catch (error) { report.error = error.stack; process.exitCode = 1; }
finally { fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2)); await browser.close(); }
console.log(JSON.stringify({ passed: report.passed, cases: report.cases.length, error: report.error, errors }));
