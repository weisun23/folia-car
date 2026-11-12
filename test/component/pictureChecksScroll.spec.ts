import { expect, test } from './fixtures';

// 使用真实浏览器输入验证滚动传递，不以派发scroll事件或读取CSS类名代替手势。
test.use({ hasTouch: true, viewport: { width: 1100, height: 800 } });

test('完整展开的样式区允许滚轮及触摸滚动外层设置，滑动不会误切换样式', async ({ mount, page }) => {
    const host = await mount('pictureChecksScroll');
    const outer = host.locator('[data-probe-settings-scroll]');
    const tile = host.locator('[role="checkbox"]').first();
    await tile.hover();
    await page.mouse.wheel(0, 240);
    await expect.poll(() => outer.evaluate(element => element.scrollTop)).toBeGreaterThan(100);
    await outer.evaluate(element => { element.scrollTop = 0; });
    const box = (await tile.boundingBox())!;
    const session = await page.context().newCDPSession(page);
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let step = 1; step <= 8; step += 1) {
        await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - step * 12 }] });
        await page.waitForTimeout(16);
    }
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await session.detach();
    await expect.poll(() => outer.evaluate(element => element.scrollTop)).toBeGreaterThan(40);
    await expect(host.locator('[data-probe-selected]')).toHaveAttribute('data-probe-selected', '20');
    await outer.evaluate(element => { element.scrollTop = 0; });
    await tile.click();
    await expect(host.locator('[data-probe-selected]')).toHaveAttribute('data-probe-selected', '19');
});

test('限制高度的选择弹层仍然内部滚动，并在边界阻止滚动穿透', async ({ mount, page }) => {
    const host = await mount('pictureChecksScroll');
    await host.locator('[data-probe-bounded]').click();
    const outer = host.locator('[data-probe-settings-scroll]');
    const grid = host.getByRole('group', { name: '测试样式' });
    await host.locator('[role="checkbox"]').first().hover();
    await page.mouse.wheel(0, 140);
    await expect.poll(() => grid.evaluate(element => element.scrollTop)).toBeGreaterThan(60);
    expect(await outer.evaluate(element => element.scrollTop)).toBe(0);
    await grid.evaluate(element => { element.scrollTop = element.scrollHeight; });
    const box = (await grid.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 240);
    await page.waitForTimeout(120);
    expect(await outer.evaluate(element => element.scrollTop)).toBe(0);
});
