import { readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { listLibrarySuites, resolveActiveLibrarySuiteId, resolveLibrarySurface } from '@/library/registry';
import { resolveLibrarySuiteInitialChoice } from '@/library/core/suite/librarySuites';

// 车机版只保留触控网格；旧版持久化的界面选择必须仍能打开全部曲库页面。
describe('car7 grid library', () => {
    it('只注册并保留 grid 曲库源码', () => {
        expect(listLibrarySuites().map(suite => suite.id)).toEqual(['grid']);
        expect(readdirSync(path.resolve(__dirname, '../../../src/library/suites'))).toEqual(['grid']);
        expect(resolveLibrarySuiteInitialChoice(undefined)).toBe('grid');
    });

    it.each(['tui', 'bravais', 'retired'])('旧选择 %s 安全回退到全部 grid 页面', suiteId => {
        expect(resolveActiveLibrarySuiteId(suiteId)).toBe('grid');
        for (const surface of ['home', 'collection', 'artist', 'account'] as const) {
            expect(resolveLibrarySurface(surface, suiteId).suiteId).toBe('grid');
        }
    });
});
