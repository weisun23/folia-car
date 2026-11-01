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
    const home = page.locator('div.absolute.inset-0.z-10').filter({ has: page.locator('[data-grid-map-canvas], [data-grid3d-slider]') }).first();
    await expect(page.locator('[data-car-action="player"]')).toBeVisible();
    const slider = page.locator('[data-grid-map-canvas], [data-grid3d-slider]').first();
    await expect(slider).toBeAttached();
    const original = await slider.elementHandle();
    await expect(home.locator('img').first()).toBeAttached();
    const image = await home.locator('img').first().elementHandle();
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
    expect(await home.locator('img').first().evaluate(node => getComputedStyle(node).animationPlayState)).toBe('paused');
    expect(await page.evaluate(() => window.__foliaCarHandleBack?.())).toBe(true);
    await expect.poll(() => page.evaluate(() => window.history.state?.view)).toBe('home');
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
