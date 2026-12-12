import { expect, test } from './fixtures';

// 保留原有四种尺寸，在真实降层CSS中检查紧凑/详情、触控命中和回调边界。
test.use({ baseURL: process.env.CAR_PLAYER_TEST_URL || 'http://127.0.0.1:4173', launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, args: ['--no-proxy-server', '--no-sandbox', '--disable-dev-shm-usage'] } });
for (const viewport of [{ width: 1280, height: 720 }, { width: 720, height: 1280 }, { width: 360, height: 800 }, { width: 1280, height: 400 }]) {
    test(`车机单行和详情底栏 ${viewport.width}x${viewport.height} 保留触控和完整入口`, async ({ page }, testInfo) => {
        await page.setViewportSize(viewport);
        await page.addInitScript(() => {
            (window as unknown as { CapacitorCustomPlatform: object }).CapacitorCustomPlatform = { name: 'android' };
        });
        await page.goto('/dev/car-player-controls.html', { waitUntil: 'domcontentloaded' });
        const shell = page.locator('[data-car-player-shell]');
        const harness = page.locator('#root');
        const room = () => page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--car-player-room')));
        for (const layout of ['compact', 'detail']) {
            await expect(shell).toHaveAttribute('data-car-player-layout', layout);
            const geometry = await shell.evaluate(element => {
                const bounds = (selector: string) => {
                    const box = element.querySelector(selector)!.getBoundingClientRect();
                    return { x: box.x, y: box.y, width: box.width, height: box.height, bottom: box.bottom };
                };
                return { shell: element.getBoundingClientRect().toJSON(), transport: bounds('[data-car-player-transport]'), title: bounds('[data-car-player-title]'), play: bounds('[data-player-control="play-pause"]') };
            });
            await testInfo.attach(`${layout}-geometry`, { body: JSON.stringify(geometry, null, 2), contentType: 'application/json' });
            await page.screenshot({ path: testInfo.outputPath(`${layout}.png`) });
            expect(geometry.shell.height).toBe(layout === 'compact' ? 72 : viewport.width <= 480 ? 140 : viewport.width <= 720 ? 148 : 156);
            expect(geometry.play.width).toBe(layout === 'compact' ? 56 : viewport.width <= 480 ? 72 : viewport.width <= 720 ? 80 : 88);
            expect(geometry.transport.x - geometry.shell.x).toBeLessThanOrEqual(8);
            expect(geometry.transport.x + geometry.transport.width).toBeLessThanOrEqual(geometry.title.x);
            expect(geometry.shell.x).toBeGreaterThanOrEqual(viewport.width > 720 ? 88 : 0);
            expect(geometry.shell.right).toBeLessThanOrEqual(viewport.width);
            expect(geometry.title.width).toBeGreaterThanOrEqual(48);
            expect(await room()).toBeGreaterThanOrEqual(geometry.shell.height + 12);
            for (const button of await shell.locator('[data-car-player-heading] > button, [data-car-player-transport] button').all()) {
                const box = await button.boundingBox();
                expect(box!.width).toBeGreaterThanOrEqual(48);
                expect(box!.height).toBeGreaterThanOrEqual(48);
            }
            // 切换布局只影响UI：不能自动触发播放、切歌或跳页。
            await expect(harness).toHaveAttribute('data-probe-plays', '0');
            await expect(harness).toHaveAttribute('data-probe-prev', '0');
            await expect(harness).toHaveAttribute('data-probe-next', '0');
            await expect(harness).toHaveAttribute('data-probe-navigate', '0');
            if (layout === 'compact') {
                await expect(shell.locator('[data-car-player-secondary]')).toHaveCount(0);
                const compactSeek = shell.locator('[data-car-compact-progress] input[type=range]');
                await expect(compactSeek).toHaveCount(viewport.width >= 840 ? 1 : 0);
                if (viewport.width >= 840) {
                    const box = await compactSeek.boundingBox();
                    expect(box!.height).toBeGreaterThanOrEqual(48);
                    expect(box!.width).toBeGreaterThanOrEqual(80);
                    await compactSeek.click();
                    await expect(harness).toHaveAttribute('data-probe-seeks', '1');
                }
                expect(await room()).toBe(88);
                await page.locator('[data-car-harness-view]').click();
            }
        }
        // 回到首页后，紧凑栏的更多必须经已有导航进入详情并展开，不能只写入随后被关闭的面板状态。
        await page.locator('[data-car-harness-view]').click();
        await expect(shell).toHaveAttribute('data-car-player-layout', 'compact');
        await shell.locator('[data-car-action="more"]').click();
        await expect(shell).toHaveAttribute('data-car-player-layout', 'detail');
        await expect(harness).toHaveAttribute('data-probe-navigate', '1');
        // 上一首、播放、下一首直接命中真实回调；标题只触发详情导航。
        await shell.locator('[data-player-slot="prev"]').click();
        await shell.locator('[data-player-control="play-pause"]').click();
        await shell.locator('[data-player-slot="next"]').click();
        await shell.locator('[data-car-player-title]').click();
        for (const name of ['plays', 'prev', 'next']) await expect(harness).toHaveAttribute(`data-probe-${name}`, '1');
        await expect(harness).toHaveAttribute('data-probe-navigate', '2');
        const range = shell.locator('input[type="range"]');
        const rangeBox = await range.boundingBox();
        expect(rangeBox!.width).toBeGreaterThanOrEqual(80);
        expect(rangeBox!.height).toBeGreaterThanOrEqual(48);
        await range.click({ position: { x: rangeBox!.width / 2, y: 8 } });
        await expect(harness).toHaveAttribute('data-probe-seeks', viewport.width >= 840 ? '2' : '1');
        for (const action of ['ai-theme', 'lyric-style', 'background']) {
            const target = shell.locator(`[data-car-action="${action}"]`);
            await target.scrollIntoViewIfNeeded();
            const box = await target.boundingBox();
            const actions = await shell.locator('[data-car-player-actions]').boundingBox();
            expect(box!.x).toBeGreaterThanOrEqual(actions!.x - 1);
            expect(box!.x + box!.width).toBeLessThanOrEqual(actions!.x + actions!.width + 1);
            if (action !== 'background') await target.click();
        }
        await expect(harness).toHaveAttribute('data-probe-commands', 'theme-generate-current,visualizer-picker,');
        await shell.getByRole('combobox').click();
        await expect(page.getByRole('listbox')).toBeVisible();
        await page.keyboard.press('Escape');
        await shell.locator('[data-car-action="more"]').click();
        expect(await page.evaluate(async () => {
            const entry = '/src/stores/useAppViewStore.ts';
            const { useAppViewStore } = await import(entry);
            return { open: useAppViewStore.getState().isPanelOpen, tab: useAppViewStore.getState().panelTab };
        })).toEqual({ open: true, tab: 'controls' });
        await page.locator('[data-car-action="favorites"]').click();
        await expect(harness).toHaveAttribute('data-probe-nav', '1');
        await expect(harness).toHaveAttribute('data-probe-plays', '1');
        await page.locator('[data-car-harness-hidden]').click();
        await expect(page.locator('[data-car-player-controls]')).toHaveAttribute('inert', '');
        expect(await room()).toBe(16);
        await page.locator('[data-car-harness-hidden]').click();
        await page.locator('[data-car-harness-song]').click();
        await expect(shell).toHaveCount(0);
        expect(await room()).toBe(16);
    });
}
