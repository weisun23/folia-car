import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { parseAst } from 'vite';

// Android 专用构建：直接编译官方锁定 API 包的纯协议模块，不启动服务器。
const require = createRequire(import.meta.url);
const virtualId = 'virtual:android-music-apis';
const nativeHttpId = 'virtual:android-music-http';
const resolvedId = `\0${virtualId}`;
const slash = value => value.replaceAll('\\', '/');
const literal = value => JSON.stringify(slash(value));

export function androidMusicApiPlugin() {
    let enabled = false;
    let cached;
    return {
        name: 'folia-android-music-apis',
        configResolved() { enabled = process.env.FOLIA_ANDROID === 'true'; },
        resolveId(id) {
            if (id === virtualId) return resolvedId;
            if (id === nativeHttpId) return path.resolve(import.meta.dirname, '../../src/android/online/nativeHttp.ts');
        },
        async load(id) {
            if (id !== resolvedId) return;
            if (!enabled) return 'const unavailable = () => { throw new Error("Android music runtime is unavailable"); }; export { unavailable as requestNetease, unavailable as requestKugou, unavailable as requestQq };';
            cached ??= compileAndroidMusicApis();
            return await cached;
        },
    };
}

/** 依赖版本来自根锁文件；发现未知 Node 依赖时由 bundler 直接阻断构建。 */
export async function compileAndroidMusicApis() {
    const root = path.resolve(import.meta.dirname, '../..');
    const local = name => path.join(root, 'src/android/online', name);
    const netease = path.dirname(require.resolve('@neteasecloudmusicapienhanced/api/package.json'));
    const kugou = path.dirname(require.resolve('kugoumusicapi/package.json'));
    const qq = path.dirname(require.resolve('@yakult-green-tea/qq-music-api/package.json'));
    const neteaseNames = new Set();
    const parse = file => parseAst(fs.readFileSync(file, 'utf8'), { lang: 'ts' });
    const walk = (node, visit) => {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) { node.forEach(child => walk(child, visit)); return; }
        if (typeof node.type !== 'string') return;
        visit(node);
        for (const [key, value] of Object.entries(node)) if (!['type', 'loc', 'range', 'parent'].includes(key)) walk(value, visit);
    };
    // 从调用参数语法树读取条件分支与模板头，登出等 ternary 路由不能被字面量正则漏掉。
    walk(parse(path.join(root, 'src/services/onlineMusic/netease/netease.ts')), node => {
        if (node.type !== 'CallExpression' || node.callee.type !== 'Identifier' || node.callee.name !== 'fetchWithCreds') return;
        walk(node.arguments[0], part => {
            const value = part.type === 'Literal' ? part.value : part.type === 'TemplateElement' ? part.value.cooked : null;
            if (typeof value !== 'string') return;
            const route = value.split('?')[0];
            if (/^\/[\w/]+$/.test(route)) neteaseNames.add(route.slice(1).replaceAll('/', '_'));
        });
    });
    // 公开 raw 契约动态组装路由，必须按其 read/write 白名单补齐；DENIED 不进入产物。
    walk(parse(path.join(root, 'src/services/onlineMusic/netease/neteaseRaw.ts')), node => {
        if (node.type === 'VariableDeclarator' && node.id.name === 'NETEASE_RAW_ENDPOINTS') {
            const table = node.init?.arguments?.[0];
            if (table?.type !== 'ObjectExpression') throw new Error('网易公开 raw 路由表结构已变化');
            for (const property of table.properties) {
                if (property.type !== 'Property' || property.computed) throw new Error('网易公开 raw 路由表出现未知条目');
                const value = property.value;
                if (value.type === 'Identifier' && value.name === 'DENIED') continue;
                if (value.type !== 'CallExpression' || value.callee.type !== 'Identifier' || !['read', 'write'].includes(value.callee.name)) throw new Error('网易公开 raw 路由权限声明已变化');
                neteaseNames.add(property.key.type === 'Identifier' ? property.key.name : property.key.value);
            }
        }
    });
    for (const name of ['register_anonimous', 'register_xeapikey', 'register_neapikey', 'song_detail']) neteaseNames.add(name);
    const kugouSource = fs.readFileSync(path.join(root, 'src/services/onlineMusic/kugou/kugouTransport.ts'), 'utf8');
    const kugouNames = [...kugouSource.match(/export const KUGOU_OPERATIONS = \[([\s\S]*?)\] as const/)[1].matchAll(/'([\w]+)'/g)].map(match => match[1]).filter(name => name !== 'logout');
    const entries = (directory, names) => [...names].map(name => `${JSON.stringify(name)}: require(${literal(path.join(directory, 'module', `${name}.js`))})`).join(',\n');
    const entry = `
        import { Buffer } from 'buffer';
        import md5 from 'blueimp-md5';
        import { androidFetch } from ${literal(local('nativeHttp.ts'))};
        import { readFileSync, writeFileSync, existsSync } from ${literal(local('nodeRuntime.js'))};
        import createRequest from ${literal(path.join(netease, 'util/request.js'))};
        import { createRequest as kugouRequest } from ${literal(path.join(kugou, 'util/request.js'))};
        import handleQq from ${literal(path.join(qq, 'dist-esm/src/serverless/index.js'))};
        const ne = { ${entries(netease, neteaseNames)} };
        const kg = { ${entries(kugou, kugouNames)} };
        let initialization;
        const initializeNetease = () => initialization ??= (async () => {
            if (!globalThis.deviceId) { globalThis.deviceId = globalThis.localStorage.getItem('folia_android_music:netease_device') || globalThis.crypto.randomUUID().replaceAll('-', ''); globalThis.localStorage.setItem('folia_android_music:netease_device', globalThis.deviceId); }
            const key = await ne.register_xeapikey({ deviceId: globalThis.deviceId }, null);
            writeFileSync('/music/xeapi_public_key', JSON.stringify(key.body));
        })().catch(error => { initialization = undefined; throw error; });
        export async function requestNetease(route, params) {
            const name = route.replace(/^\\//, '').replaceAll('/', '_');
            const module = ne[name]; if (!module) throw new Error('Android 不支持网易接口：' + route);
            await initializeNetease();
            // 不启动 Node 服务，Cookie 字符串由官方 request 解析。
            return module({ ...params }, createRequest);
        }
        export function requestKugou(operation, params) {
            const module = kg[operation]; if (!module) throw new Error('Android 不支持酷狗接口：' + operation);
            let device = globalThis.localStorage.getItem('folia_android_music:kugou_device');
            if (!device) { const guid = globalThis.crypto.randomUUID().replaceAll('-', '').toUpperCase(); const random = length => Buffer.from(globalThis.crypto.getRandomValues(new Uint8Array(length))).toString('hex').toUpperCase(); device = JSON.stringify({ KUGOU_API_PLATFORM: 'lite', KUGOU_API_GUID: guid, KUGOU_API_MID: BigInt('0x' + md5(guid)).toString(10), KUGOU_API_DEV: random(5), KUGOU_API_MAC: random(6).match(/../g).join(':'), KUGOU_API_WEBGL: BigInt('0x' + random(8)).toString(10) }); globalThis.localStorage.setItem('folia_android_music:kugou_device', device); }
            const cookie = Object.fromEntries(String(params.cookie ?? '').split(';').map(part => { const i = part.indexOf('='); return i < 0 ? ['', ''] : [part.slice(0, i).trim(), part.slice(i + 1).trim()]; }).filter(([key]) => key));
            Object.assign(cookie, JSON.parse(device));
            return module({ ...params, ...(cookie.userid ? { userid: cookie.userid, uid: cookie.userid } : {}), ...(cookie.token ? { token: cookie.token } : {}), cookie }, kugouRequest);
        }
        export const requestQq = handleQq;
    `;
    const result = await build({
        stdin: { contents: entry, resolveDir: root, sourcefile: 'androidMusicApis.js' },
        bundle: true, write: false, format: 'esm', platform: 'browser', target: 'es2022', minify: false,
        external: ['@capacitor/core'], inject: [local('bundleGlobals.js')],
        define: { global: 'globalThis', __dirname: '"/music"', 'process.env': JSON.stringify({ platform: 'lite', ENABLE_RANDOM_CN_IP: 'false' }), 'process.argv': '[]', 'process.browser': 'true' },
        plugins: [{
            name: 'android-official-api-runtime',
            setup(context) {
                // 宿主网络模块由 Vite 统一链接，避免协议 bundle 重复注册 FoliaCar 插件。
                context.onResolve({ filter: /nativeHttp(?:\.ts)?$/ }, () => ({ path: nativeHttpId, external: true }));
                context.onResolve({ filter: /^(node:)?(fs|path|os|http|https|url|zlib)$/ }, () => ({ path: local('nodeRuntime.js') }));
                context.onResolve({ filter: /^(node:)?crypto$/ }, () => ({ path: local('netease/nodeCrypto.js') }));
                context.onResolve({ filter: /^axios$/ }, () => ({ path: local('nativeAxios.cjs') }));
                context.onResolve({ filter: /^(pac-proxy-agent|tunnel|dotenv|@neteasecloudmusicapienhanced\/unblockmusic-utils)$/ }, args => ({ path: args.path, namespace: 'android-unused-node' }));
                context.onLoad({ filter: /.*/, namespace: 'android-unused-node' }, () => ({ contents: 'module.exports = { config() {}, matchID() { throw new Error("Android 不支持解锁音源"); } };', loader: 'js' }));
                context.onResolve({ filter: /register_checktoken_v2$/ }, () => ({ path: 'checktoken-v2', namespace: 'android-unsupported' }));
                context.onLoad({ filter: /.*/, namespace: 'android-unsupported' }, () => ({ contents: 'exports.getToken = async () => { throw new Error("Android 暂不支持需要网易易盾 v2 浏览器验证的操作"); };', loader: 'js' }));
                context.onResolve({ filter: /kugoumusicapi[\\/]util[\\/]runtime|\.\/runtime$/ }, args => args.importer.startsWith(kugou) ? { path: local('nodeRuntime.js') } : undefined);
                context.onLoad({ filter: /qq-music-api[\\/]dist-esm[\\/].*\.js$/ }, args => {
                    let source = fs.readFileSync(args.path, 'utf8');
                    // 新版 RPC transport 把 globalThis.fetch 当默认参数传递，函数引用也必须进入原生 HTTP。
                    if (/\bglobalThis\.fetch\b|(?<![\w.])fetch\(/.test(source)) source = `import { androidFetch } from ${literal(local('nativeHttp.ts'))};\n` + source.replace(/\bglobalThis\.fetch\b/g, 'androidFetch').replace(/(?<![\w.])fetch\(/g, 'androidFetch(');
                    return { contents: source, loader: 'js' };
                });
                context.onLoad({ filter: /kugoumusicapi[\\/]util[\\/]generate_simulate\.js$/ }, args => ({ contents: fs.readFileSync(args.path, 'utf8').replace('console.log(sidPlaintext);', ''), loader: 'js' }));
                context.onLoad({ filter: /neteasecloudmusicapienhanced[\\/]api[\\/]util[\\/]logger\.js$/ }, () => ({ contents: 'module.exports = { info() {}, debug() {}, warn() {}, error() {} };', loader: 'js' }));
                // 上游 catch 引用了 try 内的 result，会把真实网络错误覆盖成 ReferenceError。
                context.onLoad({ filter: /neteasecloudmusicapienhanced[\\/]api[\\/]module[\\/]login_qr_check\.js$/ }, args => ({ contents: fs.readFileSync(args.path, 'utf8').replace(/catch \(error\) \{[\s\S]*?\n  \}/, 'catch (error) { throw error }'), loader: 'js' }));
                context.onLoad({ filter: /neteasecloudmusicapienhanced[\\/]api[\\/]util[\\/]request\.js$/ }, args => ({ contents: fs.readFileSync(args.path, 'utf8').replaceAll("console.log('[ERR]', answer)", "console.warn('[AndroidMusic] 网易接口请求失败', { status: answer.status, code: answer.body?.code })"), loader: 'js' }));
            },
        }],
    });
    return result.outputFiles[0].text;
}
