import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// 验证精简的是功能源码与打包接入，同时钉住车机音乐和主题必须继续保留。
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

    it('删除重复曲库和重渲染器的独占目录', () => {
        for (const file of ['src/library/suites/tui', 'src/library/suites/bravais', 'src/components/visualizer/diorama', 'src/components/visualizer/hanabi', 'src/components/visualizer/backgrounds/latent']) {
            expect(exists(file), file).toBe(false);
        }
    });

    it('保留正常音乐、车机桥、轻量歌词与主题配色', () => {
        for (const file of ['src/library/suites/grid/entry.ts', 'src/services/onlineMusic/omni.ts', 'src/android/playbackBridge.ts', 'src/services/themeCache.ts', 'src/services/aiText.ts', 'src/components/visualizer/classic/entry.tsx', 'src/components/visualizer/still/entry.tsx']) {
            expect(exists(file), file).toBe(true);
        }
    });
});
