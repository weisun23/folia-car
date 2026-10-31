import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// 车机只使用普通 Web/Media3 播放，禁止重新装配桌面独占引擎。
const root = path.resolve(__dirname, '../../..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');

describe('car.9 普通播放边界', () => {
    it('移除桌面 HiFi 入口和主进程执行通道', () => {
        for (const file of ['src/App.tsx', 'electron/main.cjs', 'electron/preload.cjs']) {
            expect(read(file), file).not.toMatch(/hifi|mpv/i);
        }
        for (const file of ['src/services/hifi', 'src/components/hifi', 'electron/hifi', path.join('src/stores', 'useHifiSettingsStore.ts'), 'src/types/hifi.ts', 'shared/mpvRuntimeManifest.json', 'test/manual/hifiMpvSmoke.mjs']) {
            expect(existsSync(path.join(root, file)), file).toBe(false);
        }
    });
    it('保留浮层挂载和原生切源的程序化暂停保护', () => {
        expect(read('src/App.tsx')).toMatch(/<AppOverlays\b/);
        expect(read('src/components/app/playback/bridges/usePlaybackAudioBridge.ts')).toContain('markProgrammaticPause');
        expect(read('src/App.tsx')).toContain('consumeProgrammaticPause');
    });
});
