import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

// 车机教程的触摸入口、时间线控制与退出回归。
const STAGE = '[data-testid="ponder-stage"]';
test.beforeEach(async ({ mount }) => { await mount('ponderHint'); });
const openStage = async (page: Page) => {
    await page.locator('[data-probe-open-navigation]').click();
    await page.locator('[data-ponder-nav-target="panel-slide"]').click();
    await expect(page.locator(STAGE)).toBeVisible();
};

test.describe('触屏上的思索按钮', () => {
    test.use({ hasTouch: true, isMobile: true });

    const BULB = '[data-testid="page-ponder-touch-button"]';

    test('贴右上角，不落在右下角那堆操作按钮上', async ({ page }) => {
        const bulb = page.locator(BULB);
        await expect(bulb).toBeVisible();

        const box = (await bulb.boundingBox())!;
        const viewport = page.viewportSize()!;
        expect(box.y, '按钮跑到下半屏去了').toBeLessThan(viewport.height / 2);
        expect(box.x, '按钮不在右侧').toBeGreaterThan(viewport.width / 2);
    });

    test('露几秒自己收起来，点右上角又回来', async ({ page }) => {
        const bulb = page.locator(BULB);
        await expect(bulb).toHaveAttribute('data-ponder-touch-revealed', 'true');

        // 收起来之后不可点：留着可点的话，右上角会变成一块看不见却能按的地方。
        await expect(bulb).not.toHaveAttribute('data-ponder-touch-revealed', 'true', { timeout: 8000 });
        await expect(bulb).toHaveCSS('pointer-events', 'none');

        const viewport = page.viewportSize()!;
        await page.touchscreen.tap(viewport.width - 24, 24);
        await expect(bulb).toHaveAttribute('data-ponder-touch-revealed', 'true');
    });

    test('设置里关掉之后它整个不在', async ({ page }) => {
        await expect(page.locator(BULB)).toBeVisible();

        await page.evaluate(async () => {
            const storePath = '/src/stores/usePonderStore.ts';
            const { usePonderStore } = await import(storePath);
            usePonderStore.getState().setShowPonderTouchButton(false);
        });

        // 不是淡出，是整个不渲染 —— 关掉之后右上角那块热区也该一起失效。
        await expect(page.locator(BULB)).toHaveCount(0);
        const viewport = page.viewportSize()!;
        await page.touchscreen.tap(viewport.width - 24, 24);
        await page.waitForTimeout(300);
        await expect(page.locator(BULB)).toHaveCount(0);
    });

    test('点右上角以外的地方不会把它叫出来', async ({ page }) => {
        const bulb = page.locator(BULB);
        await expect(bulb).not.toHaveAttribute('data-ponder-touch-revealed', 'true', { timeout: 8000 });

        const viewport = page.viewportSize()!;
        await page.touchscreen.tap(viewport.width / 2, viewport.height / 2);
        await page.waitForTimeout(300);
        await expect(bulb).not.toHaveAttribute('data-ponder-touch-revealed', 'true');
    });
});


test.describe('教程控件', () => {
    test('屏幕上的下一关键帧会停住时间线，退出按钮关闭教程', async ({ page }) => {
        await openStage(page);

        // 触屏没有方向键：这对按钮是关键帧跳转唯一按得准的入口，跳完要停在那一拍上。
        await page.locator('[data-testid="ponder-next-keyframe"]').click();
        await page.waitForTimeout(1200);
        const fill = page.locator('[data-testid="ponder-progress-fill"]');
        const settled = await fill.getAttribute('style');
        await page.waitForTimeout(800);
        expect(await fill.getAttribute('style')).toBe(settled);
        await expect(page.locator(`${STAGE} .lucide-play`)).toHaveCount(1);

        await page.locator('[data-testid="ponder-exit"]').click();
        await expect(page.locator(STAGE)).toHaveCount(0);
    });

    test('Esc退出教程层', async ({ page }) => {
        await openStage(page);
        await page.keyboard.press('Escape');
        await expect(page.locator(STAGE)).toHaveCount(0);
    });
    test('一章播完出下一章箭头，点它进入下一章', async ({ page }) => {
        await openStage(page);
        const next = page.locator('[data-testid="ponder-next-chapter"]');
        await expect(next).toBeVisible({ timeout: 40000 });
        await next.click();
        await expect(page.locator(STAGE).getByText('2 / 2').first()).toBeVisible();
        await expect(page.locator('[data-testid="ponder-chapters-done"]')).toBeVisible({ timeout: 40000 });
        await expect(next).toHaveCount(0);
    });

});
