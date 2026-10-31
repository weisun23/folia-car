import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// 车机版删除扩展执行层后，内置平台与歌词样式仍应完整注册。
const root = process.cwd();
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');

describe('车机版模组移除边界', () => {
    it('删除模组源码、主进程实现和专属作者工具', () => {
        for (const directory of ['src/mods', 'electron/modSystem', 'mods', 'dev/folium']) {
            expect(existsSync(path.join(root, directory)), directory).toBe(false);
        }
    });

    it('保留七个内置音乐平台和 Classic / Still', () => {
        const registry = read('src/services/onlineMusic/providerRegistry.ts');
        for (const provider of ['netease', 'kugou', 'qq', 'bodian', 'ytm', 'spotify', 'qishui']) {
            expect(registry).toContain(`registerOnlineMusicProvider(${provider}Provider)`);
        }
        for (const mode of ['classic', 'still']) expect(existsSync(path.join(root, `src/components/visualizer/${mode}/entry.tsx`))).toBe(true);
    });

    it('普通启动和主进程不再装配模组或暴露模组 IPC', () => {
        expect(read('src/bootstrap.tsx')).not.toMatch(/bootFolium|startFoliumForMainWindow/);
        expect(read('electron/main.cjs')).not.toMatch(/createModSystem|MOD_SYSTEM_ENABLED/);
        expect(read('electron/preload.cjs')).not.toContain('folia-mods:');
    });
});
