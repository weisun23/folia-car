import { expect, test } from './fixtures';

// 实测最终像素几何，避免只检查class或transform而漏掉字体缩放及按钮布局兼容问题。
test.use({ hasTouch: true, viewport: { width: 900, height: 700 } });

async function geometry(button: import('@playwright/test').Locator) {
    return button.evaluate(element => {
        const frame = element.getBoundingClientRect();
        const track = element.firstElementChild!.getBoundingClientRect();
        const knob = element.querySelector('[data-toggle-knob]')!.getBoundingClientRect();
        return { frame: frame.toJSON(), track: track.toJSON(), knob: knob.toJSON() };
    });
}

test('车机开关在16px和24px根字体下保持轨道、旋钮尺寸及垂直居中', async ({ mount, page }) => {
    const host = await mount('settingsToggleGeometry');
    for (const size of [16, 24]) {
        await page.evaluate(value => { document.documentElement.style.fontSize = `${value}px`; }, size);
        for (const name of ['on', 'off', 'disabled']) {
            const g = await geometry(host.locator(`[data-probe-toggle="${name}"] [role="switch"]`));
            expect(g.frame.width).toBe(56);
            expect(g.frame.height).toBe(48);
            expect(g.track.width).toBe(40);
            expect(g.track.height).toBe(24);
            expect(g.knob.width).toBe(18);
            expect(g.knob.height).toBe(18);
            expect(Math.abs(g.track.y + g.track.height / 2 - g.knob.y - g.knob.height / 2)).toBeLessThan(0.6);
            expect(Math.abs(g.frame.y + g.frame.height / 2 - g.track.y - g.track.height / 2)).toBeLessThan(0.6);
        }
    }
});

test('按钮不使用Grid布局时轨道仍居中，轨道外的触摸区也可切换', async ({ mount, page }) => {
    const host = await mount('settingsToggleGeometry');
    // 模拟旧按钮布局无法执行Grid对齐；不是声称当前浏览器已变为旧WebView。
    await page.addStyleTag({ content: '.st-toggle { display: block !important; text-align: left !important; }' });
    const button = host.locator('[data-probe-toggle="on"] [role="switch"]');
    const g = await geometry(button);
    expect(Math.abs(g.frame.x + g.frame.width / 2 - g.track.x - g.track.width / 2)).toBeLessThan(0.6);
    expect(Math.abs(g.frame.y + g.frame.height / 2 - g.track.y - g.track.height / 2)).toBeLessThan(0.6);
    await button.tap({ position: { x: 28, y: 42 } });
    await expect(button).toHaveAttribute('aria-checked', 'false');
    await expect(host.locator('[data-probe-switch-changes]')).toHaveAttribute('data-probe-switch-changes', '1');
    await expect(host.locator('[data-probe-toggle="disabled"] [role="switch"]')).toBeDisabled();
});
