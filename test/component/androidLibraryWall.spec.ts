import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';

// 用 Chromium 的真实触摸输入验证四向拖动，规模断言不替代实车帧率验收。
const offset = (canvas: Locator) => canvas.evaluate(element => {
    const transform = new DOMMatrix(getComputedStyle(element).transform);
    return { x: Math.round(transform.m41), y: Math.round(transform.m42) };
});

test('Native嵌套级联导航不再给每张卡启动Web动画', async ({ page }) => {
    await page.addInitScript(() => {
        const animate = Element.prototype.animate;
        (window as unknown as { cardEntryAnimations: number }).cardEntryAnimations = 0;
        Element.prototype.animate = function (...args: Parameters<Element['animate']>) {
            if (this.closest('[data-folia-grid-item-id]')) (window as unknown as { cardEntryAnimations: number }).cardEntryAnimations++;
            return animate.apply(this, args);
        };
    });
    await page.goto('/dev/android-wall-perf.html?cascade-test=1', { waitUntil: 'commit' });
    await page.locator('[data-perf-collection]').click();
    await expect(page.locator('[data-car-wall-canvas="collection"] [data-folia-grid-item-id]').first()).toBeAttached();
    await page.waitForTimeout(350);
    expect(await page.evaluate(() => (window as unknown as { cardEntryAnimations: number }).cardEntryAnimations)).toBe(0);
});

test('Native歌曲墙使用平面卡片且不挂旋转背面或强制3D层', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1024, height: 600 });
    await page.goto('/dev/android-wall-perf.html');
    await page.locator('[data-perf-collection]').click();
    const cards = page.locator('[data-car-wall-canvas="collection"] [data-folia-grid-item-id]');
    await expect(cards.first()).toBeAttached();
    const structure = await cards.evaluateAll(elements => ({
        cards: elements.length,
        perspective: elements.filter(element => getComputedStyle(element).perspective !== 'none').length,
        backfaces: elements.flatMap(element => [...element.querySelectorAll<HTMLElement>('[style]')]).filter(element => element.style.transform.includes('rotateY(180deg)')).length,
        preserve3d: elements.flatMap(element => [...element.querySelectorAll<HTMLElement>('[style]')]).filter(element => getComputedStyle(element).transformStyle === 'preserve-3d').length,
        forcedLayers: elements.flatMap(element => [...element.querySelectorAll<HTMLElement>('[style]')]).filter(element => element.style.willChange === 'transform, opacity').length,
    }));
    await testInfo.attach('native-card-surface', { body: JSON.stringify(structure, null, 2), contentType: 'application/json' });
    expect(structure.cards).toBeGreaterThan(0);
    expect(structure.cards).toBeLessThan(150);
    expect(structure.backfaces).toBe(0);
    expect(structure.perspective).toBe(0);
    expect(structure.preserve3d).toBe(0);
    expect(structure.forcedLayers).toBe(0);
});

test('Native平面歌曲卡保留选歌、暂停恢复及删除淡出和原始变更', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1024, height: 600 });
    await page.goto('/dev/android-wall-perf.html?surface-test=1');
    await page.locator('[data-perf-collection]').click();
    const canvas = page.locator('[data-car-wall-canvas="collection"]');
    const cards = canvas.locator('[data-folia-grid-item-id]');
    await expect(cards).toHaveCount(3);
    const first = cards.filter({ hasText: '收藏 0' });
    await first.locator('.theme-polaroid-card').first().click();
    await expect.poll(() => page.evaluate(() => window.__car15SurfaceSelection)).toBe('local-0');
    const firstBody = await first.locator('.theme-polaroid-card').first().elementHandle();
    await page.locator('[data-perf-pause]').click();
    await page.locator('[data-perf-pause]').click();
    expect(await firstBody?.evaluate(element => element.isConnected)).toBe(true);
    await page.locator('[data-car-collection-heading]').click();
    await page.locator('[data-ponder="grid-view-edit-mode"]').click();
    await page.locator('[data-car-collection-heading]').click();
    const remove = first.locator('button:has(svg.lucide-x)');
    await remove.click();
    const surface = first.locator(':scope > div').first();
    await expect(surface).toHaveCSS('pointer-events', 'none');
    const fade = await surface.evaluate(element => ({ inlineOpacity: (element as HTMLElement).style.opacity, duration: getComputedStyle(element).transitionDuration, transition: getComputedStyle(element).transitionProperty }));
    await testInfo.attach('native-removal-fade', { body: JSON.stringify(fade, null, 2), contentType: 'application/json' });
    expect(fade.inlineOpacity).toBe('0');
    expect(fade.transition).toBe('opacity');
    expect(parseFloat(fade.duration)).toBeGreaterThanOrEqual(0.4);
    await expect(first).toHaveCount(0);
    await expect(cards).toHaveCount(2);
    await expect.poll(() => page.evaluate(() => window.__car15RemovalCalls)).toBe(1);
});

async function dragTouch(page: Page, canvas: Locator, dx: number, dy: number) {
    const bounds = await canvas.locator('..').boundingBox();
    if (!bounds) throw new Error('四向墙未挂载');
    const x = bounds.x + bounds.width / 2; const y = bounds.y + bounds.height / 2 - 60;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let step = 1; step <= 10; step++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx * step / 10, y: y + dy * step / 10 }] });
        await page.waitForTimeout(20);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    await page.waitForTimeout(550);
}

test('Android歌曲墙触摸上下左右均移动，3000首仍只挂载视口卡且可切回纵向网格', async ({ page }) => {
    await page.addInitScript(() => {
        (window as unknown as { CapacitorCustomPlatform: object }).CapacitorCustomPlatform = { name: 'android' };
        localStorage.setItem('android_library_view', 'wall');
    });
    await page.goto('/dev-probe.html?probe=collectionGrid');
    const canvas = page.locator('[data-grid-canvas]');
    await expect(canvas).toBeVisible();
    const layer = page.locator('[data-folia-grid-item-id]');
    await expect(layer.first()).toBeVisible();
    for (const [dx, dy] of [[-150, 0], [150, 0], [0, -150], [0, 150]]) {
        const before = await offset(canvas);
        await dragTouch(page, canvas, dx, dy);
        const after = await offset(canvas);
        expect((after.x - before.x) * Math.sign(dx) + (after.y - before.y) * Math.sign(dy)).toBeGreaterThan(50);
    }
    await page.locator('[data-probe-many]').click();
    await expect(page.locator('[data-probe-tracks="3000"]')).toHaveCount(1);
    expect(await layer.count()).toBeGreaterThan(0);
    expect(await layer.count()).toBeLessThan(100);
    await page.evaluate(async () => {
        const storeEntry = '/src/stores/useHomeLayoutSettingsStore.ts';
        const { useHomeLayoutSettingsStore } = await import(storeEntry);
        useHomeLayoutSettingsStore.getState().handleSetAndroidLibraryView('grid');
    });
    await expect(page.locator('[data-car-cover-grid]')).toBeVisible();
    await expect(canvas).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('android_library_view'))).toBe('grid');
    const secondTrack = page.locator('[data-car-cover-index="1"] > button').first();
    await secondTrack.focus();
    await expect(secondTrack).toHaveAttribute('aria-current', 'true');
    await page.evaluate(async () => {
        const storeEntry = '/src/stores/useHomeLayoutSettingsStore.ts';
        const { useHomeLayoutSettingsStore } = await import(storeEntry);
        useHomeLayoutSettingsStore.getState().handleSetAndroidLibraryView('wall');
    });
    await expect.poll(() => page.evaluate(() => {
        const frame = document.querySelector('[data-grid-canvas]')!.parentElement!.getBoundingClientRect();
        return [...document.querySelectorAll('[data-folia-grid-item-id]')].map(element => {
            const box = element.getBoundingClientRect();
            return { text: element.textContent ?? '', distance: Math.hypot(box.x + box.width / 2 - frame.x - frame.width / 2, box.y + box.height / 2 - frame.y - frame.height / 2) };
        }).sort((a, b) => a.distance - b.distance)[0]?.text;
    })).toContain('Track 001');
});

test('Android首页3000歌单复用目录墙，真实四向触摸后仍可点开原歌单', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.addInitScript(() => {
        (window as unknown as { CapacitorCustomPlatform: object }).CapacitorCustomPlatform = { name: 'android' };
        localStorage.setItem('android_library_view', 'wall');
    });
    await page.goto('/dev-probe.html');
    await page.evaluate(async () => {
        await window.unmount();
        const homeEntry = '/src/library/suites/grid/home/DesktopGrid3DSurface.tsx';
        const [homeSource, probeSource] = await Promise.all([homeEntry, '/dev/probes/main.tsx'].map(async entry => (await fetch(entry)).text()));
        // 采用 Vite 当前依赖版本的完整 URL，避免少掉 ?v 后载入第二份 React。
        const reactEntry = homeSource.match(/from\s*["']([^"']*\/react\.js[^"']*)["']/)?.[1];
        const reactDomEntry = probeSource.match(/from\s*["']([^"']*\/react-dom_client\.js[^"']*)["']/)?.[1];
        if (!reactEntry || !reactDomEntry) throw new Error('未读取到探针正在使用的 React 依赖');
        const entries = [reactEntry, reactDomEntry, homeEntry, '/src/services/baseThemes.ts', '/src/android/car.css'];
        const [reactModule, reactDom, homeModule, themeModule] = await Promise.all(entries.map(entry => import(entry)));
        const React = reactModule.default;
        document.documentElement.dataset.foliaCar = 'true';
        const cover = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="#526d82"/></svg>')}`;
        const items = Array.from({ length: 3000 }, (_, index) => ({ id: `playlist-${index}`, name: `歌单 ${index}`, coverUrl: cover }));
        const state = window as unknown as { car12Opened: { id: string; index: number } | null };
        state.car12Opened = null;
        const Home = () => {
            const [focusedIndex, setFocusedIndex] = React.useState(50);
            return React.createElement('div', { style: { position: 'fixed', inset: 0 } }, React.createElement(homeModule.DesktopGrid3DSurface, {
                title: '歌单', mapButtonLabel: '目录', items, focusedIndex, onFocusedIndexChange: setFocusedIndex,
                onSelect: (item: { id: string }, index: number) => { state.car12Opened = { id: item.id, index }; },
                theme: themeModule.DEFAULT_THEME, isDaylight: false, directoryKey: 'car12-browser-wall',
            }));
        };
        const createRoot = reactDom.createRoot ?? reactDom.default.createRoot;
        createRoot(document.getElementById('root')!).render(React.createElement(Home));
    });
    const canvas = page.locator('[data-grid-map-canvas]');
    await expect(canvas).toBeVisible();
    const cards = page.locator('[data-grid-map-item-id]');
    await expect(cards.first()).toBeAttached();
    expect(await cards.count()).toBeGreaterThan(0);
    expect(await cards.count()).toBeLessThan(150);
    for (const [dx, dy] of [[-150, 0], [150, 0], [0, -150], [0, 150]]) {
        const before = await offset(canvas);
        await dragTouch(page, canvas, dx, dy);
        const after = await offset(canvas);
        expect((after.x - before.x) * Math.sign(dx) + (after.y - before.y) * Math.sign(dy)).toBeGreaterThan(50);
        expect(await cards.count()).toBeLessThan(150);
        expect(await page.evaluate(() => (window as unknown as { car12Opened: unknown }).car12Opened)).toBeNull();
    }
    // 选择墙中央可见卡片的封面区域，避免把标题/列表工具栏当作点开成功。
    const target = await cards.evaluateAll(elements => {
        const frame = document.querySelector('[data-grid-map-canvas]')!.parentElement!.getBoundingClientRect();
        const centerX = frame.x + frame.width / 2; const centerY = frame.y + frame.height / 2;
        return elements.map(element => {
            const box = element.getBoundingClientRect();
            return { id: element.getAttribute('data-grid-map-item-id')!, x: box.x + box.width / 2,
                y: box.y + Math.min(box.height / 3, 70), distance: Math.hypot(box.x + box.width / 2 - centerX, box.y + box.height / 2 - centerY) };
        }).sort((a, b) => a.distance - b.distance)[0];
    });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: target.x, y: target.y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    await expect.poll(() => page.evaluate(() => (window as unknown as { car12Opened: unknown }).car12Opened)).toEqual({ id: target.id, index: Number(target.id.slice('playlist-'.length)) });
});

test('Android旧核无aspect-ratio时目录与歌曲拍立得封面有图无图均保持方形，现代CSS与满版尺寸保留', async ({ page }) => {
    await page.addInitScript(() => {
        (window as unknown as { CapacitorCustomPlatform: object }).CapacitorCustomPlatform = { name: 'android' };
    });
    await page.goto('/dev-probe.html');
    await page.evaluate(async () => {
        await window.unmount();
        const cardEntry = '/src/library/suites/grid/shared/PolaroidCard.tsx';
        const [cardSource, probeSource] = await Promise.all([cardEntry, '/dev/probes/main.tsx'].map(async entry => (await fetch(entry)).text()));
        const reactEntry = cardSource.match(/from\s*["']([^"']*\/react\.js[^"']*)["']/)?.[1];
        const reactDomEntry = probeSource.match(/from\s*["']([^"']*\/react-dom_client\.js[^"']*)["']/)?.[1];
        if (!reactEntry || !reactDomEntry) throw new Error('未读取到探针正在使用的 React 依赖');
        const entries = [reactEntry, reactDomEntry, cardEntry, '/src/library/suites/grid/directory/GridMap.tsx', '/src/services/baseThemes.ts'];
        const [reactModule, reactDom, cardModule, mapModule, themeModule] = await Promise.all(entries.map(entry => import(entry)));
        const React = reactModule.default;
        const createRoot = reactDom.createRoot ?? reactDom.default.createRoot;
        const root = createRoot(document.getElementById('root')!);
        const originalSupports = CSS.supports.bind(CSS);
        const cover = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="30" height="60"><rect width="30" height="60" fill="#526d82"/></svg>')}`;
        const state = window as unknown as { renderAspectFixture: (legacy: boolean) => void };
        state.renderAspectFixture = legacy => {
            CSS.supports = ((property: string, value?: string) => property === 'aspect-ratio' ? !legacy : originalSupports(property, value!)) as typeof CSS.supports;
            document.getElementById('disable-fixture-aspect')?.remove();
            if (legacy) {
                const style = document.createElement('style'); style.id = 'disable-fixture-aspect';
                style.textContent = '.aspect-square { aspect-ratio: auto !important; }'; document.head.append(style);
            }
            const cards = [false, true].map(withCover => React.createElement('div', { key: String(withCover), 'data-aspect-fixture': `polaroid-${withCover}` }, React.createElement(cardModule.PolaroidCard, {
                item: { id: `track-${withCover}`, name: '歌曲', description: withCover ? '较长介绍'.repeat(40) : '', coverUrl: withCover ? cover : undefined },
                theme: themeModule.DEFAULT_THEME, isDaylight: false, mode: 'collection', t: (key: string) => key,
                cardWidth: 220, cardHeight: 290, onSelect() {}, onCenter() {},
            })));
            const fullBleed = React.createElement('div', { 'data-aspect-fixture': 'full-bleed' }, React.createElement(cardModule.PolaroidCard, {
                item: { id: 'full-bleed', name: '满版' }, fullBleedCover: true,
                theme: themeModule.DEFAULT_THEME, isDaylight: false, mode: 'collection', t: (key: string) => key,
                cardWidth: 220, cardHeight: 290, onSelect() {}, onCenter() {},
            }));
            const directory = React.createElement('div', { style: { width: 640, height: 400, position: 'relative' } }, React.createElement(mapModule.GridMap, {
                embedded: true, directoryKey: 'legacy-aspect-fixture', title: '目录',
                items: [{ id: 'directory-empty', name: '无封面' }, { id: 'directory-cover', name: '有封面', coverUrl: cover }],
                theme: themeModule.DEFAULT_THEME, isDaylight: false, onBack() {}, onSelectCollection() {},
            }));
            root.render(React.createElement('div', { key: String(legacy), style: { display: 'flex' } }, ...cards, fullBleed, directory));
        };
        state.renderAspectFixture(true);
    });
    const photos = page.locator('[data-aspect-fixture] .aspect-square, [data-grid-map-item-id] .aspect-square');
    await expect(photos).toHaveCount(4);
    await expect(page.locator('[data-grid-map-item-id="directory-cover"] img')).toBeAttached();
    for (const photo of await photos.all()) {
        const box = await photo.evaluate(element => ({ width: element.clientWidth, height: element.clientHeight, inlineHeight: (element as HTMLElement).style.height }));
        expect(box.height).toBeGreaterThan(100);
        expect(Math.abs(box.height - box.width)).toBeLessThanOrEqual(1);
        expect(box.inlineHeight).not.toBe('');
    }
    await expect(page.locator('[data-aspect-fixture="full-bleed"] .theme-polaroid-card')).toHaveCSS('height', '290px');
    await page.evaluate(() => (window as unknown as { renderAspectFixture: (legacy: boolean) => void }).renderAspectFixture(false));
    await expect(photos).toHaveCount(4);
    for (const photo of await photos.all()) {
        const box = await photo.evaluate(element => ({ width: element.clientWidth, height: element.clientHeight, inlineHeight: (element as HTMLElement).style.height }));
        expect(Math.abs(box.height - box.width)).toBeLessThanOrEqual(1);
        expect(box.inlineHeight).toBe('');
    }
});

test('Android360手机目录工具栏保持单行，所有动作及主卡中心都可真实触摸', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.addInitScript(() => {
        (window as unknown as { CapacitorCustomPlatform: object }).CapacitorCustomPlatform = { name: 'android' };
        localStorage.setItem('android_library_view', 'wall');
    });
    await page.goto('/dev-probe.html');
    await page.evaluate(async () => {
        await window.unmount();
        const homeEntry = '/src/library/suites/grid/home/DesktopGrid3DSurface.tsx';
        const [homeSource, probeSource] = await Promise.all([homeEntry, '/dev/probes/main.tsx'].map(async entry => (await fetch(entry)).text()));
        const reactEntry = homeSource.match(/from\s*["']([^"']*\/react\.js[^"']*)["']/)?.[1];
        const reactDomEntry = probeSource.match(/from\s*["']([^"']*\/react-dom_client\.js[^"']*)["']/)?.[1];
        if (!reactEntry || !reactDomEntry) throw new Error('未读取到探针正在使用的 React 依赖');
        const entries = [reactEntry, reactDomEntry, homeEntry, '/src/services/baseThemes.ts', '/src/android/car.css'];
        const [reactModule, reactDom, homeModule, themeModule] = await Promise.all(entries.map(entry => import(entry)));
        const React = reactModule.default;
        document.documentElement.dataset.foliaCar = 'true';
        const state = window as unknown as { mobileSelected: string | null; mobileActions: string[] };
        state.mobileSelected = null; state.mobileActions = [];
        const icon = React.createElement('svg', { width: 13, height: 13, viewBox: '0 0 16 16', 'aria-hidden': true }, React.createElement('circle', { cx: 8, cy: 8, r: 5 }));
        const actions = ['Import Folder', 'Refresh', 'Import Playlist'].map(label => ({ id: label, label, icon, onClick: () => state.mobileActions.push(label) }));
        const tabs = ['Folders', 'Albums', 'Artists', 'Playlists'].map((label, index) => ({ id: label, label, icon, active: index === 0, onClick() {} }));
        // 与实包phone报告一致：可用636px，首页header128px，底部播放器预算220px。
        const home = React.createElement(homeModule.DesktopGrid3DSurface, { title: 'Folders', mapButtonLabel: 'Directory',
            items: [{ id: 'all-songs', name: 'All Songs' }, { id: 'folder', name: 'FoliaCarQA' }], tabs, actions,
            focusedIndex: 0, onFocusedIndexChange() {}, onSelect: (item: { id: string }) => { state.mobileSelected = item.id; },
            theme: themeModule.DEFAULT_THEME, isDaylight: false, directoryKey: 'car12-phone-directory',
        });
        const stage = React.createElement('div', { style: { position: 'fixed', top: 0, left: 0, width: '100%', height: 636, display: 'flex', flexDirection: 'column' } },
            React.createElement('header', { style: { height: 128, flexShrink: 0 } }, 'Home tabs / Search'),
            React.createElement('main', { style: { flex: 1, minHeight: 0 } }, home),
            React.createElement('div', { 'data-phone-player': '', style: { position: 'absolute', bottom: 0, left: 16, right: 16, height: 220, zIndex: 100, background: '#ddd' } }, 'Player'));
        const createRoot = reactDom.createRoot ?? reactDom.default.createRoot;
        createRoot(document.getElementById('root')!).render(stage);
    });
    const toolbar = page.locator('[data-car-home-directory-toolbar]');
    await expect(toolbar).toBeVisible();
    expect((await toolbar.boundingBox())!.height).toBeLessThanOrEqual(64);
    const cdp = await page.context().newCDPSession(page);
    for (const label of ['Import Folder', 'Refresh', 'Import Playlist']) {
        const button = toolbar.getByRole('button', { name: label, exact: true });
        await expect(button).toBeVisible();
        const box = (await button.boundingBox())!;
        expect(box.width).toBeGreaterThanOrEqual(48); expect(box.height).toBeGreaterThanOrEqual(48);
        expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(360);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
    expect(await page.evaluate(() => (window as unknown as { mobileActions: string[] }).mobileActions)).toEqual(['Import Folder', 'Refresh', 'Import Playlist']);
    await expect(toolbar.getByRole('tab')).toHaveCount(4);
    const card = page.locator('[data-grid-map-item-id="all-songs"] .theme-polaroid-card');
    await expect(card).toBeVisible();
    const hit = await card.evaluate(element => {
        const box = element.getBoundingClientRect(); const x = box.x + box.width / 2; const y = box.y + box.height / 2;
        return { x, y, hit: element.contains(document.elementFromPoint(x, y)) };
    });
    expect(hit.hit).toBe(true);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: hit.x, y: hit.y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    await expect.poll(() => page.evaluate(() => (window as unknown as { mobileSelected: string | null }).mobileSelected)).toBe('all-songs');
});
