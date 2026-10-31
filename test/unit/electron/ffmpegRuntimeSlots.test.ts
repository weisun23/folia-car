import { createRequire } from 'module';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import packageJson from '../../../package.json';

// test/unit/electron/ffmpegRuntimeSlots.test.ts
// The mod exporters and the transcode fallback share one resolver but need different binaries:
// the bundled runtime is audio-only and cannot answer a transparent video export, and a full
// build dropped in for exports carries codecs the shipped runtime lacks. These tests lock all
// three candidate slots apart - environment override, in-repo directory, packaged directory -
// and lock the packaging destination to the one the transcode fallback actually looks in.

const require = createRequire(import.meta.url);
const {
    resolveFfmpeg,
    TRANSCODE_RUNTIME_DIR,
    RUNTIME_SLOTS,
    FFMPEG_BINARY_NAME,
} = require('../../../electron/ffmpeg.cjs') as {
    resolveFfmpeg: (options: { appGetAppPath: () => string; packagedDirName?: string; }) => Promise<{ candidates: string[]; }>;
    TRANSCODE_RUNTIME_DIR: string;
    RUNTIME_SLOTS: Record<string, { envVar: string; localDirName: string }>;
    FFMPEG_BINARY_NAME: string;
};

const RESOURCES = path.join('/tmp', 'folia-resources-fixture');
const APP_PATH = path.join('/tmp', 'folia-app-fixture');
const TRANSCODE_SLOT = RUNTIME_SLOTS[TRANSCODE_RUNTIME_DIR];
const originalResourcesPath = process.resourcesPath;
const originalOverrides = new Map(
    [TRANSCODE_SLOT.envVar].map(name => [name, process.env[name]] as const),
);

// `resourcesPath` only exists inside Electron, so the packaged candidate has to be simulated.
const withResourcesPath = async (packagedDirName: string | undefined, env: Record<string, string> = {}) => {
    Object.defineProperty(process, 'resourcesPath', { value: RESOURCES, configurable: true });
    originalOverrides.forEach((_value, name) => { delete process.env[name]; });
    Object.entries(env).forEach(([name, value]) => { process.env[name] = value; });
    const result = await resolveFfmpeg({ appGetAppPath: () => APP_PATH, packagedDirName });
    return result.candidates;
};

afterEach(() => {
    Object.defineProperty(process, 'resourcesPath', { value: originalResourcesPath, configurable: true });
    originalOverrides.forEach((value, name) => {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
    });
});

describe('ffmpeg runtime slots', () => {
    it('默认解析音频转码运行时，并保留开发与打包路径', async () => {
        const candidates = await withResourcesPath(undefined);
        expect(candidates).toContain(path.join(RESOURCES, TRANSCODE_RUNTIME_DIR, FFMPEG_BINARY_NAME));
        expect(candidates).toContain(path.join(APP_PATH, TRANSCODE_SLOT.localDirName, FFMPEG_BINARY_NAME));
    });

    it('音频转码环境覆盖路径优先于开发和打包目录', async () => {
        const override = path.join('/tmp', 'folia-transcode-ffmpeg');
        const candidates = await withResourcesPath(TRANSCODE_RUNTIME_DIR, { [TRANSCODE_SLOT.envVar]: override });
        expect(candidates[0]).toBe(override);
    });

    it('packages the bundled runtime into the directory the transcode fallback reads', () => {
        const destinations = packageJson.build.extraResources
            .filter(entry => typeof entry.from === 'string' && entry.from.startsWith('build/ffmpeg/'))
            .map(entry => entry.to);
        expect(destinations).toEqual([TRANSCODE_RUNTIME_DIR]);
    });
});
