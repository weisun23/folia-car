import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// 车机版只保留触控曲库，首页、集合、歌手与账户入口仍随源码一起提供。
const ROOT = path.resolve(__dirname, '../../..');
describe('library suite entries', () => {
    it('只保留完整的 grid suite', () => {
        expect(readdirSync(path.join(ROOT, 'src/library/suites'))).toEqual(['grid']);
        for (const file of ['entry.ts', 'home/Grid3D.tsx', 'collection/GridCollectionSurface.tsx', 'artist/GridArtistSurface.tsx', 'account/GridAccountSurface.tsx']) {
            expect(existsSync(path.join(ROOT, 'src/library/suites/grid', file)), file).toBe(true);
        }
    });
});
