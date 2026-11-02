import { expect, test } from '@playwright/test';
import { installBaseState, mockNeteaseApi, openApp, svgDataUrl } from './helpers/appFixtures';

// 在真实 App 中验证歌单按钮、共享搜索框、系统返回及车机短屏定位，使用隔离接口桩。
test.use({ serviceWorkers: 'block' });
for (const viewport of [{ width: 1024, height: 600 }, { width: 412, height: 915 }]) {
    test(`Android 歌单搜索与系统返回 ${viewport.width}x${viewport.height}`, async ({ page }, testInfo) => {
        await page.setViewportSize(viewport);
        await installBaseState(page, { neteaseMode: 'logged-in', preserveNativeMediaQueries: true });
        await page.addInitScript(() => localStorage.setItem('playback_entry_view_chosen', 'true'));
        await mockNeteaseApi(page, 'logged-in');
        await page.route('**/__mock_netease__/playlist/track/all?*', route => route.fulfill({ json: {
            songs: Array.from({ length: 9 }, (_, index) => ({ id: 8000 + index, name: `Track ${index + 1}`,
                ar: [{ id: 21, name: 'Fixture Artist' }], al: { id: 201, name: 'Fixture Album', picUrl: svgDataUrl('T', '#0f766e') }, dt: 180000 })),
            privileges: [],
        } }));
        await openApp(page);
        await expect(page.locator('[data-grid3d-slider]')).toBeAttached();
        // 先通过 Web 接口桩加载集合，再切换原生展示边界，避免伪造原生网络实现。
        await page.evaluate(async () => {
            const navigationEntry = '/src/stores/useCollectionNavigationStore.ts';
            const { useCollectionNavigationStore } = await import(/* @vite-ignore */ navigationEntry);
            useCollectionNavigationStore.getState().openRoot({ source: 'online', providerId: 'netease', id: 9001, type: 'playlist', name: 'Daily Mix', trackCount: 9 }, 'home');
        });
        const collection = page.locator('[data-library-surface="collection"]');
        await expect(collection.locator('[data-folia-grid-item-id]')).toHaveCount(9);
        await page.evaluate(async () => {
            const bridgeEntry = '/src/android/nativeBridge.ts';
            const source = await (await fetch(bridgeEntry)).text();
            const capacitorEntry = source.match(/from\s*["']([^"']*@capacitor_core[^"']*)["']/)?.[1];
            if (!capacitorEntry) throw new Error('未找到应用使用的 Capacitor 入口');
            const { Capacitor } = await import(/* @vite-ignore */ capacitorEntry);
            Capacitor.isNativePlatform = () => true;
            Capacitor.getPlatform = () => 'android';
            document.documentElement.dataset.foliaCar = 'true';
            const cssEntry = '/src/android/car.css';
            await import(/* @vite-ignore */ cssEntry);
            const backEntry = '/src/android/backNavigation.ts';
            const { installAndroidBackNavigation } = await import(/* @vite-ignore */ backEntry);
            installAndroidBackNavigation();
            const viewEntry = '/src/stores/useAppViewStore.ts';
            const { useAppViewStore } = await import(/* @vite-ignore */ viewEntry);
            useAppViewStore.getState().setIsPanelOpen(true);
        });
        await page.evaluate(async () => {
            const viewEntry = '/src/stores/useAppViewStore.ts';
            const { useAppViewStore } = await import(/* @vite-ignore */ viewEntry);
            useAppViewStore.getState().setIsPanelOpen(false);
        });
        await expect(collection.locator('[data-folia-grid-item-id]')).toHaveCount(9);
        await collection.locator('[data-car-collection-search]').click();
        const filter = page.getByTestId('command-palette-filter');
        await expect(filter).toBeVisible();
        const input = filter.locator('input');
        await input.fill('Track 2');
        await expect(collection.locator('[data-folia-grid-item-id]')).toHaveCount(1);
        const box = await input.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.height).toBeGreaterThanOrEqual(48);
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.y).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width);
        await page.screenshot({ path: testInfo.outputPath('search.png') });
        await page.evaluate(() => window.__foliaCarHandleBack?.());
        await expect(filter).toBeHidden();
        await expect(collection).toBeVisible();
        await page.evaluate(() => window.__foliaCarHandleBack?.());
        await expect(collection.locator('[data-folia-grid-item-id]')).toHaveCount(9);
        await expect(collection).toBeVisible();
    });
}
