import { expect, test } from './fixtures';

// 用真实 Chromium 生命周期区分息屏恢复后的 DOM 隐藏与合成层失绘；不触发手势或播放。
test('Android暂停歌曲墙经过页面冻结恢复后无需触摸仍保留可见卡与位置', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.addInitScript(() => {
        (window as unknown as { CapacitorCustomPlatform: object }).CapacitorCustomPlatform = { name: 'android' };
        localStorage.setItem('android_library_view', 'wall');
        localStorage.setItem('visualizer_frame_rate', '30');
    });
    await page.goto('/dev-probe.html?probe=collectionGrid');
    const cards = page.locator('[data-folia-grid-item-id]');
    await expect(cards.first()).toBeVisible();
    await page.evaluate(async () => {
        const limiterEntry = '/src/utils/frameRateLimiter.ts';
        const { installGlobalVisualizerFrameRateLimiter } = await import(limiterEntry);
        installGlobalVisualizerFrameRateLimiter(30);
    });
    await page.mouse.move(160, 420);
    await page.mouse.wheel(0, 230);
    const snapshot = () => page.evaluate(() => {
        const canvas = document.querySelector('[data-grid-canvas]')!;
        const cards = [...document.querySelectorAll<HTMLElement>('[data-folia-grid-item-id]')];
        return { transform: getComputedStyle(canvas).transform, mounted: cards.length,
            visible: cards.filter(card => getComputedStyle(card).display !== 'none' && Number(getComputedStyle(card).opacity) > 0).map(card => card.dataset.foliaGridItemId) };
    });
    await expect.poll(async () => (await snapshot()).visible.length).toBeGreaterThan(0);
    let previous = await snapshot();
    await expect.poll(async () => {
        const next = await snapshot();
        const settled = next.transform === previous.transform;
        previous = next;
        return settled && next.transform !== 'none';
    }).toBe(true);
    const before = await snapshot();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
    await cdp.send('Page.setWebLifecycleState', { state: 'active' });
    await expect.poll(snapshot).toEqual(before);
    await cdp.detach();
});

test('Android目录墙在30FPS和暂停状态冻结恢复后保留原卡与位置', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.addInitScript(() => {
        (window as unknown as { CapacitorCustomPlatform: object }).CapacitorCustomPlatform = { name: 'android' };
        localStorage.setItem('android_library_view', 'wall');
    });
    await page.goto('/dev-probe.html');
    await page.evaluate(async () => {
        await window.unmount();
        const mapEntry = '/src/library/suites/grid/directory/GridMap.tsx';
        const [mapSource, probeSource] = await Promise.all([mapEntry, '/dev/probes/main.tsx'].map(async entry => (await fetch(entry)).text()));
        const reactEntry = mapSource.match(/from\s*["']([^"']*\/react\.js[^"']*)["']/)?.[1];
        const reactDomEntry = probeSource.match(/from\s*["']([^"']*\/react-dom_client\.js[^"']*)["']/)?.[1];
        if (!reactEntry || !reactDomEntry) throw new Error('未读取到探针正在使用的 React 依赖');
        const entries = [reactEntry, reactDomEntry, mapEntry, '/src/services/baseThemes.ts', '/src/utils/frameRateLimiter.ts'];
        const [reactModule, reactDom, mapModule, themeModule, limiter] = await Promise.all(entries.map(entry => import(entry)));
        limiter.installGlobalVisualizerFrameRateLimiter(30);
        const React = reactModule.default;
        const createRoot = reactDom.createRoot ?? reactDom.default.createRoot;
        createRoot(document.getElementById('root')!).render(React.createElement('div', { style: { position: 'fixed', inset: 0 } }, React.createElement(mapModule.GridMap, {
            embedded: true, directoryKey: 'resume-directory-fixture', title: '目录', initialFocusedIndex: 12,
            items: Array.from({ length: 3000 }, (_, index) => ({ id: `resume-${index}`, name: `目录 ${index}` })),
            theme: themeModule.DEFAULT_THEME, isDaylight: false, onBack() {}, onSelectCollection() {},
        })));
    });
    await expect(page.locator('[data-grid-map-item-id="resume-12"]')).toBeVisible();
    const snapshot = () => page.evaluate(() => ({
        transform: getComputedStyle(document.querySelector('[data-grid-map-canvas]')!).transform,
        visible: [...document.querySelectorAll<HTMLElement>('[data-grid-map-item-id]')].filter(card => getComputedStyle(card).display !== 'none').map(card => card.dataset.gridMapItemId),
    }));
    const before = await snapshot();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
    await cdp.send('Page.setWebLifecycleState', { state: 'active' });
    await expect.poll(snapshot).toEqual(before);
    await cdp.detach();
    expect(before.visible.length).toBeGreaterThan(0);
});
