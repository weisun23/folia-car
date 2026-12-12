import { expect, test } from '@playwright/test';
import { installBaseState, mockNeteaseApi, openApp } from './helpers/appFixtures';

// 在真实 App 的导航与 Home 生命周期中验证 Android 系统返回；数据使用隔离桩，不连接原生或真实账号。
test('Android系统返回播放页时保留同一首页节点、封面与目录会话，隐藏页暂停绘制', async ({ page }) => {
    await installBaseState(page, { neteaseMode: 'logged-in', preserveNativeMediaQueries: true });
    await page.addInitScript(() => localStorage.setItem('playback_entry_view_chosen', 'true'));
    await mockNeteaseApi(page, 'logged-in');
    await openApp(page);
    await expect(page.locator('[data-grid3d-slider]')).toBeAttached();
    // 账号数据先由 Web 桩载入，再启用 Android 展示边界，避免伪造任何原生网络和播放器实现。
    await page.evaluate(async () => {
        const entry = '/src/android/nativeBridge.ts';
        const source = await (await fetch(entry)).text();
        const capacitorEntry = source.match(/from\s*["']([^"']*@capacitor_core[^"']*)["']/)?.[1];
        if (!capacitorEntry) throw new Error('未找到当前应用使用的 Capacitor 入口');
        const { Capacitor } = await import(/* @vite-ignore */ capacitorEntry);
        Capacitor.isNativePlatform = () => true;
        Capacitor.getPlatform = () => 'android';
        document.documentElement.dataset.foliaCar = 'true';
        const cssEntry = '/src/android/car.css';
        await import(/* @vite-ignore */ cssEntry);
        const backEntry = '/src/android/backNavigation.ts';
        const { installAndroidBackNavigation } = await import(/* @vite-ignore */ backEntry);
        installAndroidBackNavigation();
        const directoryEntry = '/src/library/core/directory/useLibraryDirectorySessionStore.ts';
        const { useLibraryDirectorySessionStore } = await import(/* @vite-ignore */ directoryEntry);
        useLibraryDirectorySessionStore.getState().openDirectory('home:online:netease:playlists');
        useLibraryDirectorySessionStore.getState().setQuery('home:online:netease:playlists', 'Daily');
    });
    // 首次更新使展示树采用 Android 布局，再从真正的固定播放入口进入。
    await page.evaluate(async () => {
        const entry = '/src/stores/useAppViewStore.ts';
        const { useAppViewStore } = await import(/* @vite-ignore */ entry);
        useAppViewStore.getState().setIsPanelOpen(true);
    });
    await page.evaluate(async () => {
        const entry = '/src/stores/useAppViewStore.ts';
        const { useAppViewStore } = await import(/* @vite-ignore */ entry);
        useAppViewStore.getState().setIsPanelOpen(false);
    });
    const home = page.locator('div.absolute.inset-0.z-10').filter({ has: page.locator('[data-car-cover-grid]') }).first();
    await expect(page.locator('[data-car-action="player"]')).toBeVisible();
    // car.27 起默认目录是纵向虚拟网格。跟踪真实首行及它的滚动父容器，仍检查节点和封面是否复用。
    const slider = home.locator('[data-car-cover-grid] [role="listitem"]').first();
    await expect(slider).toBeAttached();
    const original = await slider.elementHandle();
    await expect(home.locator('img').first()).toBeAttached();
    const image = await home.locator('img').first().elementHandle();
    const imageBox = await image!.boundingBox();
    if (!imageBox) throw new Error('首页封面没有可用的命中坐标');
    const imagePoint = { x: imageBox.x + imageBox.width / 2, y: imageBox.y + imageBox.height / 2 };
    const position = await original!.evaluate(node => ({ transform: getComputedStyle(node).transform, scrollTop: node.parentElement!.scrollTop }));
    const coverSource = await image!.getAttribute('src');
    const requests: string[] = [];
    page.on('request', request => { if (request.url().includes('__mock_netease__')) requests.push(request.url()); });
    await page.locator('[data-car-action="player"]').click();
    await expect.poll(() => page.evaluate(() => window.history.state?.view)).toBe('player');
    // 超过旧卸载时钟，验证等待后的真实节点身份。
    await page.waitForTimeout(500);
    expect(await original!.evaluate(node => node.isConnected)).toBe(true);
    await expect(home).toHaveAttribute('data-car-home-paused', 'true');
    expect(await home.evaluate(node => getComputedStyle(node).visibility)).toBe('hidden');
    // 子层显式 visible / auto 能覆盖祖先的继承值；隐藏必须覆盖整棵保留树，避免透明首页拦截播放页点击。
    expect.soft(await original!.evaluate(node => getComputedStyle(node).visibility)).toBe('hidden');
    expect.soft(await image!.evaluate(node => getComputedStyle(node).visibility)).toBe('hidden');
    expect.soft(await image!.evaluate(node => getComputedStyle(node).pointerEvents)).toBe('none');
    expect.soft(await home.evaluate((node, point) => node.contains(document.elementFromPoint(point.x, point.y)), imagePoint)).toBe(false);
    expect(await home.locator('img').first().evaluate(node => getComputedStyle(node).animationPlayState)).toBe('paused');
    expect(await page.evaluate(() => window.__foliaCarHandleBack?.())).toBe(true);
    await expect.poll(() => page.evaluate(() => window.history.state?.view)).toBe('home');
    await expect(slider).toBeVisible();
    expect(await original!.evaluate(node => node.isConnected)).toBe(true);
    expect(await image!.evaluate(node => node.isConnected)).toBe(true);
    expect(await image!.getAttribute('src')).toBe(coverSource);
    expect(await original!.evaluate(node => ({ transform: getComputedStyle(node).transform, scrollTop: node.parentElement!.scrollTop }))).toEqual(position);
    expect(await page.evaluate(async () => {
        const entry = '/src/library/core/directory/useLibraryDirectorySessionStore.ts';
        const { useLibraryDirectorySessionStore } = await import(/* @vite-ignore */ entry);
        const state = useLibraryDirectorySessionStore.getState();
        return { key: state.openDirectoryKey, query: state.sessions['home:online:netease:playlists']?.query };
    })).toEqual({ key: 'home:online:netease:playlists', query: 'Daily' });
    expect(requests).toEqual([]);
});
