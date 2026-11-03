import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

// 合成3000项走真实曲库宿主与触摸事件；只验证布局和交互，不冒充实车帧率。
const canvasSelector = '[data-car-mosaic-canvas]';
test.use({ hasTouch: true, isMobile: true, deviceScaleFactor: 3 });
const camera = (page: Page) => page.locator(canvasSelector).evaluate(element => {
    const matrix = new DOMMatrix(getComputedStyle(element).transform);
    return { x: matrix.m41, y: matrix.m42 };
});
// 只检查真正进入视口的矩形，不要求已移动过的缓冲区与精确逐像素窗口完全相同。
const missingVisibleCards = (page: Page) => page.locator('[data-car-mosaic-wall]').evaluate(async wall => {
    const path = '/src/library/suites/grid/shared/androidMosaicLayout.ts';
    const { getMosaicCard } = await import(path);
    const matrix = new DOMMatrix(getComputedStyle(wall.querySelector('[data-car-mosaic-canvas]')!).transform);
    const mounted = new Set(Array.from(wall.querySelectorAll('[data-car-mosaic-card]')).map(card => Number(card.getAttribute('data-car-cover-index'))));
    const width = wall.clientWidth, height = wall.clientHeight;
    const unit = Math.max(44, Math.min(64, width / 18));
    const missing: number[] = [];
    for (let index = 0; index < 3000; index++) {
        const card = getMosaicCard(index, unit);
        if (card.x + matrix.m41 < width && card.x + card.width + matrix.m41 > 0 && card.y + matrix.m42 < height && card.y + card.height + matrix.m42 > 0 && !mounted.has(index)) missing.push(index);
    }
    return missing;
});
const drag = async (page: Page, dx: number, dy: number) => {
    const box = await page.locator('[data-car-mosaic-wall]').boundingBox();
    if (!box) throw new Error('拼贴墙未挂载');
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let step = 1; step <= 10; step++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx * step / 10, y: y + dy * step / 10 }] });
        await page.waitForTimeout(20);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    await page.waitForTimeout(800);
    await expect.poll(async () => {
        const before = await camera(page);
        await page.waitForTimeout(150);
        const after = await camera(page);
        return before.x === after.x && before.y === after.y;
    }).toBe(true);
};

test('旧墙拖动后切到随机墙，首页第一次可信轻触即可打开歌单', async ({ page }) => {
    await page.setViewportSize({ width: 412, height: 915 });
    await page.goto('/dev/android-wall-perf.html?library-view=wall', { waitUntil: 'commit' });
    await expect(page.locator('[data-grid-map-canvas]')).toBeAttached({ timeout: 60_000 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 300, y: 500 }] });
    for (let step = 1; step <= 10; step++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 300 - step * 15, y: 500 - step * 5 }] });
        await page.waitForTimeout(20);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(800);
    await page.evaluate(async () => {
        const path = '/src/stores/useHomeLayoutSettingsStore.ts';
        const { useHomeLayoutSettingsStore } = await import(path);
        useHomeLayoutSettingsStore.getState().handleSetAndroidLibraryView('mosaic');
    });
    await expect(page.locator('[data-car-mosaic-card]').first()).toBeAttached();
    const target = await page.locator('[data-car-mosaic-card]').evaluateAll(cards => cards.map(card => {
        const box = card.getBoundingClientRect();
        return { id: card.getAttribute('data-car-cover-index'), x: box.x + box.width / 2, y: box.y + box.height / 2 };
    }).find(point => point.x > 40 && point.x < innerWidth - 40 && point.y > 160 && point.y < innerHeight - 40));
    expect(target).toBeDefined();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: target!.x, y: target!.y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(() => page.evaluate(() => window.__car15SurfaceSelection)).toBe(target!.id);
    await cdp.detach();
});

test('1200px JPEG位图走图库缩图并在重开后复用磁盘缓存', async ({ page }) => {
    const jpeg = await page.evaluate(() => {
        const canvas = document.createElement('canvas'); canvas.width = 1200; canvas.height = 1200;
        const context = canvas.getContext('2d')!;
        const gradient = context.createLinearGradient(0, 0, 1200, 1200); gradient.addColorStop(0, '#127a8e'); gradient.addColorStop(1, '#ee9b51');
        context.fillStyle = gradient; context.fillRect(0, 0, 1200, 1200);
        return canvas.toDataURL('image/jpeg', 0.9).split(',')[1];
    });
    let requests = 0;
    let builds = 0;
    page.on('console', message => { if (message.text().includes('[AndroidCoverGrid] 已缓存图库轻量封面')) builds++; });
    await page.route('http://covers.test/cover/**', route => {
        requests++;
        return route.fulfill({ status: 200, contentType: 'image/jpeg', headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' }, body: Buffer.from(jpeg, 'base64') });
    });
    const ready = async () => {
        await page.waitForFunction(() => {
            const cards = document.querySelectorAll('[data-car-mosaic-card]');
            const images = [...document.querySelectorAll<HTMLImageElement>('[data-car-mosaic-card] img')];
            return cards.length > 0 && images.length === cards.length && images.every(image => image.complete && image.naturalWidth > 0);
        }, null, { timeout: 60_000 });
        expect(await page.locator('[data-car-mosaic-card] img').evaluateAll(images => images.every(image => (image as HTMLImageElement).naturalWidth === 512 && (image as HTMLImageElement).naturalHeight === 512))).toBe(true);
        expect(await page.locator('[data-car-mosaic-card] img').first().evaluate(image => {
            const canvas = document.createElement('canvas'); canvas.width = 1; canvas.height = 1;
            const context = canvas.getContext('2d')!; context.drawImage(image as HTMLImageElement, 0, 0, 1, 1);
            const pixel = context.getImageData(0, 0, 1, 1).data;
            return pixel[3] === 255 && pixel[0] + pixel[1] + pixel[2] > 30;
        })).toBe(true);
    };
    await page.goto('/dev/android-wall-perf.html?library-view=mosaic&surface=collection&cover-base=http%3A%2F%2Fcovers.test', { waitUntil: 'commit' });
    await ready();
    const firstRequests = requests;
    const firstBuilds = builds;
    expect(firstRequests).toBeGreaterThan(0);
    expect(firstBuilds).toBeGreaterThan(0);
    await page.reload({ waitUntil: 'commit' });
    await ready();
    expect(requests).toBe(firstRequests);
    expect(builds).toBe(firstBuilds);
});

for (const viewport of [{ width: 1280, height: 720 }, { width: 412, height: 915 }, { width: 740, height: 300 }]) {
    test(`随机墙${viewport.width}×${viewport.height}真实四向拖动、零交叠及列表返回保留镜头`, async ({ page }, testInfo) => {
        await page.setViewportSize(viewport);
        await page.goto('/dev/android-wall-perf.html?library-view=mosaic&long=1', { waitUntil: 'commit' });
        // 开发探针首次需编译完整曲库依赖；不把Vite冷启动计入拖动等待。
        await expect(page.locator('[data-car-mosaic-card]').first()).toBeAttached({ timeout: 60_000 });
        for (const [dx, dy] of [[-100, 0], [100, 0], [0, -80], [0, 80]]) {
            const before = await camera(page);
            await drag(page, dx, dy);
            const after = await camera(page);
            expect((after.x - before.x) * Math.sign(dx) + (after.y - before.y) * Math.sign(dy)).toBeGreaterThan(30);
            expect(await page.locator('[data-car-mosaic-card]').count()).toBeLessThan(100);
            expect(await page.evaluate(() => window.__car15SurfaceSelection)).toBeUndefined();
            expect(await missingVisibleCards(page)).toEqual([]);
        }
        const geometry = await page.locator('[data-car-mosaic-card]').evaluateAll(elements => {
            const boxes = elements.map(element => element.getBoundingClientRect());
            let overlaps = 0;
            for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
                if (Math.min(boxes[i].right, boxes[j].right) > Math.max(boxes[i].left, boxes[j].left) && Math.min(boxes[i].bottom, boxes[j].bottom) > Math.max(boxes[i].top, boxes[j].top)) overlaps++;
            }
            return { overlaps, tooSmall: boxes.filter(box => box.width < 48 || box.height < 48).length, shapes: [...new Set(boxes.map(box => `${Math.round(box.width)}×${Math.round(box.height)}`))] };
        });
        expect(geometry.overlaps).toBe(0);
        expect(geometry.tooSmall).toBe(0);
        expect(geometry.shapes.length).toBeGreaterThan(2);
        await page.locator('[data-perf-collection]').click();
        await expect(page.locator('[data-car-library-view="mosaic"]')).toBeVisible();
        await drag(page, -100, -50);
        expect(await missingVisibleCards(page)).toEqual([]);
        const beforeList = await camera(page);
        const image = await page.locator('[data-car-mosaic-card] img').first().elementHandle();
        await page.locator('[data-car-gallery-view-toggle]').click();
        await expect(page.locator('[data-car-gallery-view-toggle]')).toHaveAttribute('aria-pressed', 'true');
        await expect(page.getByTestId('side-panel-list')).toBeVisible();
        await expect(page.locator('[data-car-mosaic-wall]')).toHaveCSS('pointer-events', 'none');
        await page.locator('[data-car-gallery-view-toggle]').click();
        await expect(page.getByTestId('side-panel-list')).toHaveCount(0);
        await expect(page.locator('[data-car-mosaic-wall]')).toBeVisible();
        expect(await camera(page)).toEqual(beforeList);
        expect(await image?.evaluate(element => element.isConnected)).toBe(true);
        await page.screenshot({ path: testInfo.outputPath('mosaic.png') });
        await testInfo.attach('geometry', { body: JSON.stringify(geometry), contentType: 'application/json' });
    });
}
