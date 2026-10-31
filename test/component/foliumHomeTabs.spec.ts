import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { buildServiceStubModule, LOCAL_MUSIC_SERVICE_ROUTE } from '../../dev/probes/homeBehavior/serviceStubModule';
import '../../dev/probes/homeBehavior/probeApi';

// test/component/foliumHomeTabs.spec.ts
// Real Home adapters in both suites: owned page lifecycle, full-size layout, and ShadowRoot input isolation.
// 页内 Tab 只在越过首尾时才绕回。

type HomeTabWindow = Window & {
    __homeTabTest: { mounts: number; cleanups: number; unregister: () => void };
};



/** 与 ui.openHomeTab 一样从模组那边打开页面（不经首页上的入口）。 */
const openPageFromMod = (page: Page, id = 'home-test:messages') => page.evaluate(async value => {
    const registryPath = '/src/mods/folium/registries/homeTabs.ts';
    const { selectFoliumHomeTab } = await import(registryPath);
    return selectFoliumHomeTab(value) as boolean;
}, id);

/** 第二个模组页面（同一个模组；id 排在 messages 后面）。 */
const registerSecondPage = (page: Page) => page.evaluate(async () => {
    const registryPath = '/src/mods/folium/registries/homeTabs.ts';
    const { homeTabsRegistry } = await import(registryPath);
    homeTabsRegistry.register('home-test', {
        id: 'notes', label: { en: 'Home Notes' },
        mount(container: HTMLElement) {
            const heading = document.createElement('h2'); heading.textContent = 'Owned notes page';
            container.append(heading);
        },
    });
});

async function registerPage(page: Page) {
    await page.evaluate(async () => {
        const registryPath = '/src/mods/folium/registries/homeTabs.ts';
        const { homeTabsRegistry } = await import(registryPath);
        const state = { mounts: 0, cleanups: 0, unregister: () => {} };
        (window as unknown as HomeTabWindow).__homeTabTest = state;
        state.unregister = homeTabsRegistry.register('home-test', {
            id: 'messages', label: { en: 'Home Messages', 'zh-CN': '首页私信' },
            mount(container: HTMLElement) {
                state.mounts++;
                const heading = document.createElement('h2'); heading.textContent = 'Owned message page';
                const input = document.createElement('textarea'); input.setAttribute('aria-label', 'Message draft');
                const button = document.createElement('button'); button.textContent = 'Draft action';
                container.style.display = 'grid'; container.style.gridTemplateColumns = '240px 1fr';
                container.append(heading, input, button);
                return () => { state.cleanups++; };
            },
        }).unregister;
    });
}

for (const suite of ['grid'] as const) {
    test(`${suite}: contributed navigation opens a full page, isolates input, and returns to native tabs`, async ({ mount, page }) => {
        await page.route(LOCAL_MUSIC_SERVICE_ROUTE, route => route.fulfill({ contentType: 'text/javascript', body: buildServiceStubModule() }));
        await mount('homeBehavior');
        await expect.poll(() => page.evaluate(() => window.__homeProbe?.ready() ?? false)).toBe(true);
        await page.evaluate(value => window.__homeProbe!.setSuite(value), suite);
        await registerPage(page);
        const nativeRoot = page.locator('[data-ponder-page-scope="grid-page"]');
        const entry = nativeRoot.getByRole('button', { name: 'Home Messages', exact: true });
        await entry.click();
        const homePage = page.locator('[data-folium-home-page="home-test:messages"]');
        await expect(homePage.getByText('Owned message page')).toBeVisible();
        const host = homePage.locator('[data-folium-kind="home-tab"]');
        const box = (await host.boundingBox())!;
        expect(box.width).toBeGreaterThan(1000);
        expect(box.height).toBeGreaterThan(800);
        // 桌面版自绘标题栏的拖拽区占窗口最上面 32px（AppShell 的 h-8）：返回按钮与页签整块都要在它下面才点得到。
        for (const control of [homePage.getByRole('button', { name: 'Back to library' }), homePage.getByRole('navigation')]) {
            expect((await control.boundingBox())!.y).toBeGreaterThanOrEqual(32);
        }
        const nativeTab = await page.evaluate(() => window.__homeProbe!.tab());
        const draft = homePage.getByRole('textbox', { name: 'Message draft' });
        await draft.fill('Hello ');
        await draft.press('End');
        await page.keyboard.type('world');
        await draft.press('Enter');
        await page.keyboard.type('Second line');
        await expect(draft).toHaveValue('Hello world\nSecond line');
        await draft.press('Control+Enter');
        await draft.press('Tab');
        await expect(homePage.getByRole('button', { name: 'Draft action' })).toBeFocused();
        expect(await page.evaluate(() => window.__homeProbe!.tab())).toBe(nativeTab);
        await expect(homePage).toBeVisible();
        // Native navigation still wins when it reselects the same source tab.
        // 首页 surface 挂着：命令交给它的页签句柄，宿主那一支（selectHomeViewTab）不该被用到。
        await page.evaluate(async key => {
            const factoryPath = '/src/components/command-palette/commandFactories.ts';
            const { createHomeTabCommand } = await import(factoryPath);
            createHomeTabCommand(key, '', '', []).execute('', { navigation: {
                selectHomeViewTab: () => { throw new Error('the mounted home surface should take the tab'); },
                navigateToHome: () => {},
            } });
        }, nativeTab);
        await expect(homePage).toHaveCount(0);
        await entry.click();
        await expect(homePage.getByText('Owned message page')).toBeVisible();
        // 这一步不能被绕过（直接写 homeViewTab 时搜索框会一直开着）。
        await homePage.getByRole('button', { name: 'Albums', exact: true }).click();
        await expect(homePage).toHaveCount(0);
        expect(await page.evaluate(() => window.__homeProbe!.tab())).toBe('albums');
        expect(await page.evaluate(() => {
            const state = (window as unknown as HomeTabWindow).__homeTabTest;
            return state.mounts === state.cleanups;
        })).toBe(true);
    });
}

test('Grid Tab and Shift+Tab reach contributed pages and then leave native cycling for page focus', async ({ mount, page }) => {
    await page.route(LOCAL_MUSIC_SERVICE_ROUTE, route => route.fulfill({ contentType: 'text/javascript', body: buildServiceStubModule() }));
    await mount('homeBehavior');
    await expect.poll(() => page.evaluate(() => window.__homeProbe?.ready() ?? false)).toBe(true);
    await registerPage(page);
    const nativeRoot = page.locator('[data-ponder-page-scope="grid-page"]');
    await nativeRoot.getByRole('button', { name: 'Playlists', exact: true }).click();
    const homePage = page.locator('[data-folium-home-page="home-test:messages"]');
    for (let step = 0; step < 8 && await homePage.count() === 0; step++) await page.keyboard.press('Tab');
    await expect(homePage.getByRole('button', { name: 'Home Messages', exact: true })).toBeFocused();
    const nativeTab = await page.evaluate(() => window.__homeProbe!.tab());
    await page.keyboard.press('Tab');
    await expect(homePage.getByRole('textbox', { name: 'Message draft' })).toBeFocused();
    expect(await page.evaluate(() => window.__homeProbe!.tab())).toBe(nativeTab);
    await homePage.getByRole('button', { name: 'Playlists', exact: true }).click();
    await expect(homePage).toHaveCount(0);
    await page.keyboard.press('Shift+Tab');
    await expect(homePage.getByRole('button', { name: 'Home Messages', exact: true })).toBeFocused();
    expect(await page.evaluate(() => window.__homeProbe!.tab())).toBe('playlist');
});

test('page focus wraps inside the page through the ShadowRoot and returns to the opener on close', async ({ mount, page }) => {
    await page.route(LOCAL_MUSIC_SERVICE_ROUTE, route => route.fulfill({ contentType: 'text/javascript', body: buildServiceStubModule() }));
    await mount('homeBehavior');
    await expect.poll(() => page.evaluate(() => window.__homeProbe?.ready() ?? false)).toBe(true);
    await registerPage(page);
    const entry = page.locator('[data-ponder-page-scope="grid-page"]').getByRole('button', { name: 'Home Messages', exact: true });
    await entry.click();
    const homePage = page.locator('[data-folium-home-page="home-test:messages"]');
    const back = homePage.getByRole('button', { name: 'Back to library' });
    const action = homePage.getByRole('button', { name: 'Draft action' });
    await expect(homePage.getByRole('button', { name: 'Home Messages', exact: true })).toBeFocused();
    // 模组 ShadowRoot 里的最后一个控件按 Tab 回到页头第一个，页头第一个按 Shift+Tab 回到它；焦点不漏到 inert 的原生首页。
    await action.focus();
    await page.keyboard.press('Tab');
    await expect(back).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(action).toBeFocused();
    // 模组把焦点放在页面中段 tabindex=-1 的元素上（常见的焦点管理写法）：Tab 照浏览器的顺序走到紧随其后的控件，
    // 不跳回页首；Shift+Tab 也照常回到它前面的页签。
    const heading = homePage.getByRole('heading', { name: 'Owned message page' });
    const focusHeading = () => heading.evaluate(element => { (element as HTMLElement).tabIndex = -1; (element as HTMLElement).focus(); });
    await focusHeading();
    await page.keyboard.press('Tab');
    await expect(homePage.getByRole('textbox', { name: 'Message draft' })).toBeFocused();
    await focusHeading();
    await page.keyboard.press('Shift+Tab');
    await expect(homePage.getByRole('button', { name: 'Home Messages', exact: true })).toBeFocused();
    await back.click();
    await expect(homePage).toHaveCount(0);
    await expect(entry).toBeFocused();
});

test('grid: a page opened over an open collection or the directory map is drawn on top of it', async ({ mount, page }) => {
    await page.route(LOCAL_MUSIC_SERVICE_ROUTE, route => route.fulfill({ contentType: 'text/javascript', body: buildServiceStubModule() }));
    await mount('homeBehavior');
    await expect.poll(() => page.evaluate(() => window.__homeProbe?.ready() ?? false)).toBe(true);
    await registerPage(page);
    const homePage = page.locator('[data-folium-home-page="home-test:messages"]');
    const back = homePage.getByRole('button', { name: 'Back to library' });
    // 与 ui.openHomeTab 一样从模组那边打开（不经首页上的页签）：集合 / 目录图开着时也能开，它们不会被关掉。
    const openFromMod = () => page.evaluate(async () => {
        const registryPath = '/src/mods/folium/registries/homeTabs.ts';
        const { selectFoliumHomeTab } = await import(registryPath);
        return selectFoliumHomeTab('home-test:messages') as boolean;
    });
    // 页面是不是画在最上面。inert 的子树不参与命中测试（HTML 规范按 pointer-events: none 处理），盖在页面上面的
    // 集合层也会被「点穿」、照样点得到返回按钮，所以先摘掉原生首页那一层的 inert 再量，量完放回。
    const pageOnTop = () => back.evaluate(button => {
        const section = button.closest('[data-folium-home-page]')!;
        const layer = section.parentElement!.querySelector<HTMLElement>(':scope > [inert]')!;
        const rect = button.getBoundingClientRect();
        layer.inert = false;
        try {
            const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
            return Boolean(hit && section.contains(hit));
        } finally {
            layer.inert = true;
        }
    });

    await expect.poll(() => page.evaluate(() => window.__homeProbe!.open('owned'))).toBe(true);
    const collection = page.locator('[data-library-surface="collection"]');
    await expect(collection).toBeVisible();
    expect(await openFromMod()).toBe(true);
    await expect(homePage.getByText('Owned message page')).toBeVisible();
    expect(await pageOnTop()).toBe(true);
    await expect(homePage.getByRole('button', { name: 'Home Messages', exact: true })).toBeFocused();
    await back.click();
    await expect(homePage).toHaveCount(0);
    await expect(collection).toBeVisible();
    expect(await page.evaluate(() => window.__homeProbe!.stack())).toEqual(['Owned Playlist']);

    await page.evaluate(() => window.__homeProbe!.closeCollection());
    await expect(collection).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => window.__homeProbe!.openMap())).toBe(true);
    await expect.poll(() => page.evaluate(() => window.__homeProbe!.isMapOpen())).toBe(true);
    expect(await openFromMod()).toBe(true);
    await expect(homePage.getByText('Owned message page')).toBeVisible();
    expect(await pageOnTop()).toBe(true);
    await back.click();
    await expect(homePage).toHaveCount(0);
    expect(await page.evaluate(() => window.__homeProbe!.isMapOpen())).toBe(true);
});

test('grid: explicitly opening a collection while a page is open closes the page and shows the collection', async ({ mount, page }) => {
    await page.route(LOCAL_MUSIC_SERVICE_ROUTE, route => route.fulfill({ contentType: 'text/javascript', body: buildServiceStubModule() }));
    await mount('homeBehavior');
    await expect.poll(() => page.evaluate(() => window.__homeProbe?.ready() ?? false)).toBe(true);
    await registerPage(page);
    // 主窗口的 bootstrap 装的规则（探针不经 bootstrap，这里照样装上）。
    await page.evaluate(async () => {
        const dismissalPath = '/src/components/app/home/foliumHomePageDismissal.ts';
        const { installFoliumHomePageDismissal } = await import(dismissalPath);
        installFoliumHomePageDismissal();
    });
    type SavedWindow = Window & { __savedCollection?: unknown };
    const collection = page.locator('[data-library-surface="collection"]');
    // 先照常打开一次拿到真实的集合描述，再关掉。
    await expect.poll(() => page.evaluate(() => window.__homeProbe!.open('owned'))).toBe(true);
    await expect(collection).toBeVisible();
    await page.evaluate(async () => {
        const storePath = '/src/stores/useCollectionNavigationStore.ts';
        const { useCollectionNavigationStore } = await import(storePath);
        (window as SavedWindow).__savedCollection = useCollectionNavigationStore.getState().snapshot.stack[0];
        useCollectionNavigationStore.getState().clear();
    });
    await expect(collection).toHaveCount(0);

    const homePage = page.locator('[data-folium-home-page="home-test:messages"]');
    expect(await openPageFromMod(page)).toBe(true);
    await expect(homePage.getByText('Owned message page')).toBeVisible();
    // 与播放页面板、搜索结果里点专辑一样：navigateToCollection 在导航 store 上打开一个根集合。
    await page.evaluate(async () => {
        const storePath = '/src/stores/useCollectionNavigationStore.ts';
        const { useCollectionNavigationStore } = await import(storePath);
        useCollectionNavigationStore.getState().openRoot((window as SavedWindow).__savedCollection, 'player');
    });
    await expect(homePage).toHaveCount(0);
    await expect(collection).toBeVisible();
    expect(await collection.evaluate(element => Boolean(element.closest('[inert]')))).toBe(false);
    expect(await page.evaluate(() => window.__homeProbe!.stack())).toEqual(['Owned Playlist']);
});

test('a page opened from inside another keyboard window leaves focus there until that window closes', async ({ mount, page }) => {
    await page.route(LOCAL_MUSIC_SERVICE_ROUTE, route => route.fulfill({ contentType: 'text/javascript', body: buildServiceStubModule() }));
    await mount('homeBehavior');
    await expect.poll(() => page.evaluate(() => window.__homeProbe?.ready() ?? false)).toBe(true);
    await registerPage(page);
    // 设置弹窗的替身：接管键盘的窗口，Esc 的监听挂在 window 的冒泡阶段（与 SettingsModal 一样），收到就关掉自己。
    type EscapeWindow = Window & { __escapes: number };
    await page.evaluate(() => {
        const modal = document.createElement('div');
        modal.id = 'stand-in-settings';
        modal.setAttribute('data-folia-keyboard-window', 'true');
        modal.style.cssText = 'position: fixed; inset: 25%; z-index: 100; background: #222;';
        const run = document.createElement('button');
        run.textContent = 'Run mod command';
        modal.append(run);
        document.body.append(modal);
        (window as unknown as EscapeWindow).__escapes = 0;
        window.addEventListener('keydown', event => {
            if (event.key !== 'Escape') return;
            (window as unknown as EscapeWindow).__escapes++;
            modal.remove();
        });
    });
    const run = page.getByRole('button', { name: 'Run mod command' });
    await run.focus();
    // 弹窗里运行一个会打开首页页面的模组命令：页面开在弹窗后面，焦点留在弹窗里。
    expect(await openPageFromMod(page)).toBe(true);
    const homePage = page.locator('[data-folium-home-page="home-test:messages"]');
    await expect(homePage.getByText('Owned message page')).toBeVisible();
    await expect(run).toBeFocused();
    // Esc 照常到达弹窗的监听（没被页面拦下），弹窗关掉；焦点空出来之后交给页面的当前页签。
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => (window as unknown as EscapeWindow).__escapes)).toBe(1);
    await expect(page.locator('#stand-in-settings')).toHaveCount(0);
    await expect(homePage.getByRole('button', { name: 'Home Messages', exact: true })).toBeFocused();
});

test('the Home shell does not re-render for native tab changes while no page is open', async ({ mount, page }) => {
    await page.route(LOCAL_MUSIC_SERVICE_ROUTE, route => route.fulfill({ contentType: 'text/javascript', body: buildServiceStubModule() }));
    await mount('homeBehavior');
    await expect.poll(() => page.evaluate(() => window.__homeProbe?.ready() ?? false)).toBe(true);
    type CountWindow = Window & { __renderCounts?: Record<string, number> };
    // 一个窗口里 Home 渲染了几次（src/dev/renderCount 的探针；arm 之后才计数）。write 为空时是对照窗口。
    const homeRenders = (tab: string | null) => page.evaluate(async key => {
        const searchPath = '/src/stores/useSearchNavigationStore.ts';
        const { useSearchNavigationStore } = await import(searchPath);
        (window as CountWindow).__renderCounts = {};
        if (key) useSearchNavigationStore.getState().setHomeViewTab(key);
        await new Promise(resolve => setTimeout(resolve, 400));
        return (window as CountWindow).__renderCounts?.Home ?? 0;
    }, tab);
    // 先等首页静下来（账户、本地曲库种子的异步更新会经首页模型让 Home 重渲染，与要量的写入无关）。
    await expect.poll(() => homeRenders(null), { timeout: 15_000 }).toBe(0);
    expect(await homeRenders('albums')).toBe(0);
    expect(await page.evaluate(() => window.__homeProbe!.tab())).toBe('albums');
    // 装了模组、页面没开时也一样：外壳只订阅注册表条目与选中态。
    await registerPage(page);
    await expect.poll(() => homeRenders(null), { timeout: 15_000 }).toBe(0);
    expect(await homeRenders('local')).toBe(0);
});

test('grid: owner teardown closes an open page and safe re-enabling opens it again', async ({ mount, page }) => {
    await page.route(LOCAL_MUSIC_SERVICE_ROUTE, route => route.fulfill({ contentType: 'text/javascript', body: buildServiceStubModule() }));
    await mount('homeBehavior');
    await expect.poll(() => page.evaluate(() => window.__homeProbe?.ready() ?? false)).toBe(true);
    await registerPage(page);
    await page.getByRole('button', { name: 'Home Messages', exact: true }).click();
    const homePage = page.locator('[data-folium-home-page]');
    await expect(homePage.getByText('Owned message page')).toBeVisible();
    await page.evaluate(() => (window as unknown as HomeTabWindow).__homeTabTest.unregister());
    await expect(homePage).toHaveCount(0);
    expect(await page.evaluate(() => window.__homeProbe!.tab())).toBe('playlist');
    expect(await page.evaluate(() => {
        const state = (window as unknown as HomeTabWindow).__homeTabTest; return state.mounts === state.cleanups;
    })).toBe(true);
    await expect(page.locator('[data-ponder-page-scope="grid-page"]').getByRole('button', { name: 'Home Messages', exact: true })).toHaveCount(0);
    await registerPage(page);
    await page.locator('[data-ponder-page-scope="grid-page"]').getByRole('button', { name: 'Home Messages', exact: true }).click();
    await expect(homePage.getByText('Owned message page')).toBeVisible();
    await homePage.getByRole('button', { name: 'Back to library' }).click();
    await expect(homePage).toHaveCount(0);
});
