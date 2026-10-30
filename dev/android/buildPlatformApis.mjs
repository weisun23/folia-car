import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

// 编译锁定的现有协议包；crypto替换严格限于对应包，不改其他音乐平台或node_modules。
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export async function compilePlatformHost() {
    const local = name => path.join(root, 'src/android/online', name);
    const result = await build({
        entryPoints: [local('platformHost.ts')], bundle: true, write: false, format: 'iife', platform: 'browser',
        target: 'chrome74', minify: true, inject: [local('qishui/bufferGlobals.js')],
        define: { global: 'globalThis', 'process.env.NODE_ENV': '"production"' },
        plugins: [{ name: 'folia-private-platform-dependencies', setup(context) {
            context.onResolve({ filter: /^(node:)?crypto$/ }, args => {
                if (args.importer.includes('qishui-music-api')) return { path: local('qishui/nodeCrypto.js') };
                if (args.importer.includes('bodian-music-api')) return { path: local('netease/nodeCrypto.js') };
            });
            context.onResolve({ filter: /^(node:)?(https|zlib)$/ }, args => args.importer.includes('bodian-music-api')
                ? { path: local('bodian/nodeRuntime.js') } : undefined);
            context.onResolve({ filter: /^qrcode$/ }, args => args.importer.includes('bodian-music-api')
                ? { path: path.join(root, 'node_modules/qrcode/lib/browser.js') } : undefined);
        } }],
    });
    return result.outputFiles[0].text;
}
export function androidPlatformApisPlugin() {
    let enabled = false;
    return {
        name: 'folia-private-platform-host',
        configResolved() { enabled = process.env.FOLIA_ANDROID === 'true'; },
        async generateBundle() {
            if (enabled) this.emitFile({ type: 'asset', fileName: 'platform-host/host.js', source: await compilePlatformHost() });
        },
    };
}
