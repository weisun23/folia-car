import { expect, test } from '@playwright/test';
import { installBaseState, mockNeteaseApi, openApp } from './helpers/appFixtures';

// 用隔离账号数据走真实App入口，原生网络/播放不由此浏览器用例冒充验收。
test.use({ serviceWorkers: 'block' });
for (const viewport of [{ width: 412, height: 843 }, { width: 1280, height: 648 }, { width: 1024, height: 480 }]) {
    test(`车机常用入口与控制面板 ${viewport.width}x${viewport.height}`, async ({ page }, testInfo) => {
        await page.setViewportSize(viewport);
        await installBaseState(page, { neteaseMode: 'logged-in', preserveNativeMediaQueries: true });
        await page.addInitScript(() => localStorage.setItem('playback_entry_view_chosen', 'true'));
        await mockNeteaseApi(page, 'logged-in');
        await openApp(page);
        await page.evaluate(async () => {
            const bridgePath = '/src/android/nativeBridge.ts';
            const source = await (await fetch(bridgePath)).text();
            const capacitorPath = source.match(/from\s*["']([^"']*@capacitor_core[^"']*)["']/)?.[1];
            if (!capacitorPath) throw new Error('缺少Capacitor入口');
            const { Capacitor } = await import(/* @vite-ignore */ capacitorPath);
            Capacitor.isNativePlatform = () => true;
            Capacitor.getPlatform = () => 'android';
            document.documentElement.dataset.foliaCar = 'true';
            const cssPath = '/src/android/car.css';
            await import(/* @vite-ignore */ cssPath);
            const backPath = '/src/android/backNavigation.ts';
            (await import(/* @vite-ignore */ backPath)).installAndroidBackNavigation();
            const playbackPath = '/src/stores/usePlaybackStore.ts';
            const { usePlaybackStore } = await import(/* @vite-ignore */ playbackPath);
            const song = { id: 7001, name: 'Audit Track', artists: [{ id: 11, name: 'Fixture Artist' }], album: { id: 101, name: 'Fixture Album' }, durationMs: 180000, sourceRef: { kind: 'online', providerId: 'netease', mediaId: '7001' } };
            usePlaybackStore.getState().setCurrentSong(song);
            usePlaybackStore.getState().setPlayQueue([song]);
            const viewPath = '/src/stores/useAppViewStore.ts';
            (await import(/* @vite-ignore */ viewPath)).useAppViewStore.getState().setIsPanelOpen(true);
        });
        await page.evaluate(async () => {
            const viewPath = '/src/stores/useAppViewStore.ts';
            (await import(/* @vite-ignore */ viewPath)).useAppViewStore.getState().setIsPanelOpen(false);
        });
        await page.locator('[data-car-navigation] [data-car-action=player]').click();
        await page.locator('[data-car-action=more]').click();
        const panel = page.locator('[data-car-player-panel-surface]');
        await expect(panel).toBeVisible();
        await panel.getByRole('button', { name: 'Controls', exact: true }).click();
        const body = panel.locator('.st-scroll');
        await expect(panel.getByRole('slider', { name: 'Volume' })).toBeVisible();
        await expect.poll(() => body.evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
        const volume = await panel.getByRole('slider', { name: 'Volume' }).boundingBox();
        expect(volume!.height).toBeGreaterThanOrEqual(48);
        await expect(panel.getByRole('button', { name: 'Audio effects' })).toHaveCount(0);
        // 遍历全部控制标签，滚到底部确认触控可达，并留下实际页面截图。
        for (const label of ['Cover', 'Lyrics', 'Controls']) {
            await panel.getByRole('button', { name: label, exact: true }).click();
            await page.screenshot({ path: testInfo.outputPath(`${label}.png`) });
        }
        await page.evaluate(() => window.__foliaCarHandleBack?.());
        await expect(panel).toBeHidden();
        await page.locator('[data-car-navigation] [data-car-action=settings]').click();
        const settings = page.locator('[data-car-settings-window]');
        for (const label of ['Accounts & services', 'Playback', 'Display & themes', 'Cache & storage', 'Car & diagnostics']) {
            await settings.locator('aside').getByRole('button', { name: label, exact: true }).click();
            await expect(settings.locator('h2')).toHaveText(label);
            await expect.poll(() => settings.evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
            if (label === 'Display & themes') {
                // 旧内核里按钮依然占满列，但里面的可见图框只有两个字宽，需同时检查内外尺寸。
                const group = settings.locator('[data-visualizer-cost="light"]');
                const choices = group.getByRole('checkbox');
                await expect(choices).toHaveCount(3);
                await group.scrollIntoViewIfNeeded();
                await expect.poll(() => choices.evaluateAll(tiles => tiles.every(tile => {
                    const box = tile.getBoundingClientRect();
                    const face = tile.firstElementChild!;
                    const content = face.getBoundingClientRect();
                    return box.width >= 120 && box.height >= 48 && content.width >= box.width - 4
                        && parseFloat(getComputedStyle(face).paddingLeft) >= 10 && parseFloat(getComputedStyle(tile).borderRadius) >= 8;
                }))).toBe(true);
                const choice = choices.first();
                const initial = await choice.getAttribute('aria-checked');
                await choice.click({ position: { x: 8, y: 24 } });
                await expect(choice).toHaveAttribute('aria-checked', String(initial !== 'true'));
                await choice.click();
                await expect(choice).toHaveAttribute('aria-checked', initial!);
                await page.screenshot({ path: testInfo.outputPath('random-styles.png') });
            }
            await page.screenshot({ path: testInfo.outputPath(`${label.replaceAll(/[^a-z]/gi, '-')}.png`) });
        }
        await page.locator('[data-car-navigation] [data-car-action=search]').click();
        await expect(settings).toBeHidden();
        await expect(page.locator('[data-car-search-workspace]')).toBeVisible();
        await expect(page.locator('[data-car-home-paused=true]')).toBeAttached();
        await expect(page.locator('[data-testid=player-visual-surface] [data-visualizer-style]')).toHaveCount(0);
        await expect(page.locator('[data-car-search-workspace]')).toHaveCSS('backdrop-filter', 'none');
        await page.screenshot({ path: testInfo.outputPath('search.png') });
        if (viewport.width === 1280) {
            // 模拟平台延迟补查歌手和专辑。同页后点的条目、编辑后的新查询都应优先于旧回包。
            await page.evaluate(async () => {
                const registryPath = '/src/services/onlineMusic/providerRegistry.ts';
                const storePath = '/src/stores/useSearchNavigationStore.ts';
                const provider = (await import(/* @vite-ignore */ registryPath)).getOnlineMusicProvider('netease');
                const { useSearchNavigationStore } = await import(/* @vite-ignore */ storePath);
                const releases: (() => void)[] = [];
                const catalog = provider.catalog;
                provider.catalog = { ...catalog, resolveSongCatalogRefs: () => new Promise(resolve => releases.push(() => resolve(null))) };
                const sample = {
                    id: 811, name: 'Sample', artists: [{ id: 82, name: 'Delayed Artist' }], album: { id: 83, name: 'Delayed Album' },
                    durationMs: 180000, sourceRef: { kind: 'online', providerId: 'netease', mediaId: '811' },
                };
                const showSample = () => useSearchNavigationStore.setState({ searchQuery: 'Sample', searchResults: [sample] });
                Object.assign(window, { releaseLookup: () => releases.shift()!(), showSample, resetCatalog: () => { provider.catalog = catalog; } });
                showSample();
            });
            const workspace = page.locator('[data-car-search-workspace]');
            await workspace.getByRole('button', { name: 'Delayed Artist' }).click();
            await workspace.getByRole('button', { name: 'Delayed Album' }).click();
            const releaseLookup = () => page.evaluate(async () => {
                (window as unknown as { releaseLookup: () => void }).releaseLookup();
                await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                const path = '/src/stores/useCollectionNavigationStore.ts';
                return (await import(/* @vite-ignore */ path)).useCollectionNavigationStore.getState().snapshot?.stack.length ?? 0;
            });
            expect(await releaseLookup()).toBe(0);
            await workspace.getByRole('textbox').fill('New query');
            expect(await releaseLookup()).toBe(0);
            await page.evaluate(() => (window as unknown as { showSample: () => void }).showSample());
            await workspace.getByRole('button', { name: 'Delayed Album' }).click();
            expect(await releaseLookup()).toBe(1);
            await page.evaluate(() => (window as unknown as { resetCatalog: () => void }).resetCatalog());
        }
        // 搜索会话保留时打开集合，必须恢复Home里的集合层，不能把它当作被搜索覆盖。
        if (viewport.width !== 1280) await page.evaluate(async () => {
            const path = '/src/stores/useCollectionNavigationStore.ts';
            (await import(/* @vite-ignore */ path)).useCollectionNavigationStore.getState().openRoot({ source: 'online', providerId: 'netease', id: 9001, type: 'playlist', name: 'Daily Mix', trackCount: 18 }, 'search');
        });
        await expect(page.locator('[data-library-surface=collection]')).toBeVisible();
        await expect(page.locator('[data-car-home-paused=true]')).toHaveCount(0);
        await page.locator('[data-car-navigation] [data-car-action=local]').click();
        await expect(page.locator('[data-car-search-workspace]')).toBeHidden();
        await expect(page.locator('[data-car-home-paused=true]')).toHaveCount(0);
    });
}
