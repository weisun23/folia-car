import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// 官方样式恢复后，重复曲库、智能分析和模组仍不接回源码与构建链。
const root = path.resolve(__dirname, '../../..');
const exists = (file: string) => existsSync(path.join(root, file));

describe('car.7 源码精简边界', () => {
    it('删除混音模型及其专用构建链', () => {
        for (const file of ['native/folia-mnn', 'build/buildMnnRuntime.mjs', 'build/fetchModels.mjs', 'shared/modelManifest.json', 'dev/beat-this-wgsl', 'dev/htdemucs-wgsl']) {
            expect(exists(file), file).toBe(false);
        }
        const manifest = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
        expect(manifest.scripts['models:fetch']).toBeUndefined();
        expect(JSON.stringify(manifest.build.extraResources)).not.toMatch(/htdemucs|beat_this|build\/mnn/);
    });

    it('继续删除重复曲库、智能分析和模组目录', () => {
        for (const file of ['src/library/suites/tui', 'src/library/suites/bravais', 'src/services/analysis', 'src/services/automix', 'src/mods']) {
            expect(exists(file), file).toBe(false);
        }
    });

    it('保留正常音乐、车机桥、主题配色及已恢复的官方样式', () => {
        for (const file of ['src/library/suites/grid/entry.ts', 'src/services/onlineMusic/omni.ts', 'src/android/playbackBridge.ts', 'src/services/themeCache.ts', 'src/services/aiText.ts', 'src/components/visualizer/classic/entry.tsx', 'src/components/visualizer/still/entry.tsx', 'src/components/visualizer/diorama/entry.tsx', 'src/components/visualizer/hanabi/entry.tsx', 'src/components/visualizer/backgrounds/latent/entry.tsx']) {
            expect(exists(file), file).toBe(true);
        }
    });
});
