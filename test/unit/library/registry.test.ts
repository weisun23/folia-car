import { describe, expect, it, vi } from 'vitest';
import {
    DEFAULT_LIBRARY_SUITE_ID,
    forgetLibraryLayouts,
    getLibrarySuite,
    hasLibrarySuite,
    listLibrarySuiteOverlays,
    listLibrarySuites,
    resolveLibraryStage,
    resolveLibrarySurface,
    resolveLibrarySurfaceActions,
} from '@/library/registry';
import {
    buildLibrarySuiteIndex,
    LIBRARY_ACCOUNT_ACTION_IDS,
    LIBRARY_ACTION_IDS,
    LIBRARY_ARTIST_ACTION_IDS,
    LIBRARY_HOME_ACTION_IDS,
} from '@/library/core/suite/librarySuites';
import type { LibrarySuiteManifest } from '@/library/core/suite/suite.contract';

// test/unit/library/registry.test.ts
// 真实的 suite 注册表（eager glob 发现 suites/*/entry.ts）。Vitest 的 DEV 为 true，且测试配置显式
// 启用 VITE_LIBRARY_TUI=true，所以开发验证 TUI 也在。纯规则的边界情况在 core/librarySuites.test.ts。

describe('library suite registry', () => {
    it('只发现 grid，旧 suite 选择没有独立实现', () => {
        expect(listLibrarySuites().map(suite => suite.id)).toEqual(['grid']);
        expect(DEFAULT_LIBRARY_SUITE_ID).toBe('grid');
        for (const suite of ['tui', 'bravais', 'renderer']) expect(hasLibrarySuite(suite)).toBe(false);
    });

    it('still answers a suite without an account surface with the grid one as a whole', () => {
        // TUI 有了 account surface 之后，真实注册表里没有回退的例子：用真实的网格清单加一套只有首页的假 suite 验证。
        const grid = getLibrarySuite('grid')!;
        const homeOnly: LibrarySuiteManifest = {
            id: 'home-only',
            labelKey: 'home-only',
            surfaces: { home: { component: () => null, actions: [] } },
        };
        const index = buildLibrarySuiteIndex([grid, homeOnly]);
        const account = index.resolve('account', 'home-only');
        expect(account).toMatchObject({ isFallback: true });
        expect(account.suite.id).toBe('grid');
        expect(account.declaration.component).toBe(grid.surfaces.account!.component);
        // 同一份声明（含可选的诊断与后端重启）：回退时那两项照样显示。
        expect(account.declaredActions).toBe(index.resolve('account', 'grid').declaredActions);
    });

    it('still falls back to the grid artist page for a suite that does not implement it', () => {
        // TUI 实现歌手页之后，真实注册表里已经没有回退的例子：用真实的网格清单加一套只有集合页的假 suite 验证同一条规则。
        const grid = getLibrarySuite('grid')!;
        const listOnly: LibrarySuiteManifest = {
            id: 'list-only',
            labelKey: 'list-only',
            surfaces: { collection: { component: () => null, actions: ['play'] } },
        };
        const index = buildLibrarySuiteIndex([grid, listOnly]);
        const artist = index.resolve('artist', 'list-only');
        expect(artist).toMatchObject({ isFallback: true });
        expect(artist.suite.id).toBe('grid');
        expect(artist.declaration.component).toBe(grid.surfaces.artist!.component);
        expect(artist.declaredActions).toBe(index.resolve('artist', 'grid').declaredActions);
    });

    it('hands out stable results so the host can pass them as props', () => {
        expect(resolveLibrarySurface('collection', 'grid')).toBe(resolveLibrarySurface('collection', 'grid'));
        expect(resolveLibrarySurfaceActions('home', 'tui')).toBe(resolveLibrarySurfaceActions('home', 'tui'));
        expect(resolveLibrarySurfaceActions('artist', 'tui')).toBe(resolveLibrarySurfaceActions('artist', 'tui'));
    });

    it.each(['home', 'collection', 'artist', 'account'] as const)('shares the default %s result across unknown suite ids', surface => {
        const defaultSurface = resolveLibrarySurface(surface, DEFAULT_LIBRARY_SUITE_ID);
        for (let index = 0; index < 1000; index += 1) {
            // 输入可以任意变化；解析后的组件、动作与转场相同，就不应分配无限多份缓存对象。
            const unknownSurface = resolveLibrarySurface(surface, `unknown-suite-${index}`);
            expect(unknownSurface).toBe(defaultSurface);
            expect(unknownSurface.isFallback).toBe(false);
        }
    });

    it('declares what each suite implements today', () => {
        expect([...resolveLibrarySurfaceActions('collection', 'grid').actions].sort()).toEqual([...LIBRARY_ACTION_IDS].sort());
        expect(resolveLibrarySurfaceActions('collection', 'grid').extraActions)
            .toEqual(['toggle-info-panel', 'toggle-track-list', 'toggle-edit-mode']);
        expect([...resolveLibrarySurfaceActions('artist', 'grid').actions].sort()).toEqual([...LIBRARY_ARTIST_ACTION_IDS].sort());
        expect([...resolveLibrarySurfaceActions('home', 'grid').actions].sort()).toEqual([...LIBRARY_HOME_ACTION_IDS].sort());
        expect(resolveLibrarySurface('account', 'grid').declaredActions).toEqual({ actions: LIBRARY_ACCOUNT_ACTION_IDS, extraActions: [] });
    });
    // P4.5：「完成」时宿主让每套 suite 忘掉这一层的布局记录；网格的两份（集合、歌手页）都在 sessionStorage 里，TUI 没有。
    it('forgets the grid layout records of one layer and leaves the others', () => {
        // 测试环境是 node：Node 25 自带 Web Storage，CI 的 Node 24 没有，所以用内存实现顶上。
        const values = new Map<string, string>();
        vi.stubGlobal('sessionStorage', {
            getItem: (name: string) => values.get(name) ?? null,
            setItem: (name: string, value: string) => { values.set(name, value); },
            removeItem: (name: string) => { values.delete(name); },
            clear: () => values.clear(),
        });
        const key = 'online:netease:playlist:1';
        sessionStorage.setItem(`folia_gridview_state:v2:${key}`, '{}');
        sessionStorage.setItem(`folia_artist_grid_state:v2:${key}`, '{}');
        sessionStorage.setItem('folia_gridview_state:v2:online:netease:playlist:2', '{}');
        expect(getLibrarySuite('grid')?.layout?.forget).toBeTypeOf('function');
        expect(getLibrarySuite('tui')?.layout).toBeUndefined();

        forgetLibraryLayouts(key);
        expect(sessionStorage.getItem(`folia_gridview_state:v2:${key}`)).toBeNull();
        expect(sessionStorage.getItem(`folia_artist_grid_state:v2:${key}`)).toBeNull();
        expect(sessionStorage.getItem('folia_gridview_state:v2:online:netease:playlist:2')).toBe('{}');
        vi.unstubAllGlobals();
    });

    it('only the grid brings a transition layer', () => {
        expect(listLibrarySuiteOverlays().map(overlay => overlay.suiteId)).toEqual(['grid']);
        expect(resolveLibrarySurface('collection', 'tui').transitions).toBe(resolveLibrarySurface('collection', 'grid').transitions);
        expect(resolveLibrarySurface('artist', 'tui').transitions).toBe(resolveLibrarySurface('artist', 'grid').transitions);
        expect(resolveLibrarySurface('artist', 'grid').transitions?.beforeBack).toBeTypeOf('function');
    });

    it('全部旧选择均不挂载已移除的拼贴舞台', () => {
        expect(listLibrarySuites().filter(suite => suite.stage)).toEqual([]);
        for (const suite of ['grid', 'tui', 'bravais', 'nope']) expect(resolveLibraryStage(suite)).toBeNull();
    });
});
