import { expect, test } from './fixtures';

// 真实 Android 降层样式下验证两行底栏、触控命中和横滚入口，避免高权重工具类恢复旧布局。
test.use({ baseURL: process.env.CAR_PLAYER_TEST_URL || 'http://127.0.0.1:4173', launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, args: ['--no-proxy-server', '--no-sandbox', '--disable-dev-shm-usage'] } });
for (const viewport of [{ width: 1280, height: 720 }, { width: 720, height: 1280 }, { width: 360, height: 800 }, { width: 1280, height: 400 }]) {
    test(`车机两行底栏 ${viewport.width}x${viewport.height} 保留触控和完整入口`, async ({ page }, testInfo) => {
        page.on('pageerror', error => console.log('底栏页面错误', error.message));
        page.on('requestfailed', request => console.log('底栏请求失败', request.url(), request.failure()?.errorText));
        await page.setViewportSize(viewport);
        await page.addInitScript(() => {
            (window as unknown as { CapacitorCustomPlatform: object }).CapacitorCustomPlatform = { name: 'android' };
        });
        await page.goto('/dev/car-player-controls.html', { waitUntil: 'domcontentloaded' });
        const shell = page.locator('[data-car-player-shell]');
        await expect(shell).toBeVisible();
        const geometry = await shell.evaluate(element => {
            const bounds = (selector: string) => {
                const box = element.querySelector(selector)!.getBoundingClientRect();
                return { x: box.x, y: box.y, width: box.width, height: box.height, bottom: box.bottom };
            };
            return { shell: element.getBoundingClientRect().toJSON(), heading: bounds('[data-car-player-heading]'), transport: bounds('[data-car-player-transport]'), title: bounds('[data-car-player-title]'), progress: bounds('[data-car-player-progress]'), range: bounds('input[type="range"]'), actions: bounds('[data-car-player-actions]'), room: getComputedStyle(document.documentElement).getPropertyValue('--car-player-room').trim() };
        });
        console.log(`底栏尺寸 ${viewport.width}x${viewport.height}: ${JSON.stringify(geometry)}`);
        await testInfo.attach('geometry', { body: JSON.stringify(geometry, null, 2), contentType: 'application/json' });
        await page.screenshot({ path: testInfo.outputPath('player.png') });
        expect(geometry.shell.height).toBeLessThanOrEqual(130);
        expect(geometry.heading.height).toBeLessThanOrEqual(64);
        // 长标题不能把主要播放操作挤到乘客侧，也不能让底栏越过安全内容区。
        expect(geometry.transport.x - geometry.shell.x).toBeLessThanOrEqual(8);
        expect(geometry.transport.x + geometry.transport.width).toBeLessThanOrEqual(geometry.title.x);
        expect(geometry.shell.x).toBeGreaterThanOrEqual(0);
        expect(geometry.shell.right).toBeLessThanOrEqual(viewport.width);
        expect(Math.abs(geometry.progress.y - geometry.actions.y)).toBeLessThanOrEqual(1);
        expect(geometry.range.width).toBeGreaterThanOrEqual(80);
        expect(geometry.range.height).toBeGreaterThanOrEqual(48);
        expect(geometry.room).toBe('142px');
        expect(geometry.actions.height).toBeGreaterThanOrEqual(48);
        await expect(shell.locator('[data-car-action="more"]')).toHaveCount(1);
        await expect(shell.locator('[data-car-action="more"]')).toBeVisible();
        for (const selector of ['[data-car-player-heading] > button', '[data-car-player-transport] button', '[data-car-player-actions] button']) {
            for (const button of await shell.locator(selector).all()) {
                const box = await button.boundingBox();
                expect(box!.width).toBeGreaterThanOrEqual(48);
                expect(box!.height).toBeGreaterThanOrEqual(48);
            }
        }
        // 真实点击range并确认回调；触控命中区不能仅在视觉上扩大。
        await shell.locator('input[type="range"]').click({ position: { x: geometry.range.width / 2, y: 8 } });
        await expect(page.locator('[data-probe-seeks]')).not.toHaveAttribute('data-probe-seeks', '0');
        for (const action of ['ai-theme', 'lyric-style', 'background']) {
            const target = shell.locator(`[data-car-action="${action}"]`);
            await target.scrollIntoViewIfNeeded();
            const box = await target.boundingBox();
            expect(box!.x).toBeGreaterThanOrEqual(geometry.actions.x - 1);
            expect(box!.x + box!.width).toBeLessThanOrEqual(geometry.actions.x + geometry.actions.width + 1);
            if (action !== 'background') await target.click();
        }
        await expect(page.locator('[data-probe-commands]')).toHaveAttribute('data-probe-commands', 'theme-generate-current,visualizer-picker,');
        await shell.getByRole('combobox').click();
        await expect(page.getByRole('listbox')).toBeVisible();
        await page.keyboard.press('Escape');
        await shell.locator('[data-car-action="more"]').click();
        expect(await page.evaluate(async () => {
            const entry = '/src/stores/useAppViewStore.ts';
            const { useAppViewStore } = await import(entry);
            return { open: useAppViewStore.getState().isPanelOpen, tab: useAppViewStore.getState().panelTab };
        })).toEqual({ open: true, tab: 'controls' });
    });
}
