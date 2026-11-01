import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { transformSync } from 'esbuild';

// 对本项目隔离AVD的实际APK逐页点击；保存动作、可信触摸目标、画面和异常，不使用个人账号。
const argument = name => process.argv[process.argv.indexOf(name) + 1];
const serial = process.argv.includes('--serial') ? argument('--serial') : 'emulator-5570';
const avds = { 'emulator-5570': 'FoliaCarE2E_API34', 'emulator-5568': 'FoliaCarE2E_API29' };
assert(avds[serial] && process.env.ANDROID_HOME, '仅限本项目隔离模拟器，需要ANDROID_HOME');
const adb = path.join(process.env.ANDROID_HOME, 'platform-tools/adb.exe');
const run = (args, options = {}) => execFileSync(adb, ['-s', serial, ...args], { encoding: 'utf8', timeout: 40000, maxBuffer: 8 * 1024 * 1024, ...options });
assert.equal(run(['emu', 'avd', 'name']).split(/\r?\n/)[0].trim(), avds[serial]);
const stage = process.argv.includes('--stage') ? argument('--stage') : 'landscape';
assert(/^[a-z0-9-]+$/.test(stage));
const output = path.resolve('release/qa/car12/features', serial, stage);
fs.mkdirSync(output, { recursive: true });
const report = { serial, avd: avds[serial], stage, source: process.env.FOLIA_QA_SOURCE ?? '未提供源码身份', pages: [], errors: [], limitations: [], finished: false };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
let socket, sequence = 0, activePage;
const pending = new Map();
const call = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('CDP超时：' + method)); }, 25000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
});
const evaluate = async (expression, value) => {
    const code = typeof expression === 'function' ? `(${expression.toString()})(${JSON.stringify(value)})` : expression;
    const result = await call('Runtime.evaluate', { expression: transformSync(code, { target: 'chrome74', loader: 'js' }).code, returnByValue: true, awaitPromise: true });
    assert(!result.exceptionDetails, result.exceptionDetails?.exception?.description ?? result.exceptionDetails?.text);
    return result.result.value;
};
let windowBounds;
const readBounds = async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
        const file = '/sdcard/car12-pages-' + Date.now() + '.xml';
        const dumped = run(['shell', 'uiautomator', 'dump', file]);
        if (!/dumped to:/.test(dumped)) { await wait(700); continue; }
        const xml = run(['shell', 'cat', file]);
        if (/Quickstep keeps stopping/.test(xml)) {
            const close = [...xml.matchAll(/<node\b[^>]*>/g)].map(match => match[0]).find(node => /text="Close app"/.test(node));
            const rect = close && /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(close);
            if (rect) {
                report.environmentEvents ??= [];
                report.environmentEvents.push('尺寸切换触发AVD Quickstep桌面崩溃，关闭已核实的系统提示；未关闭Folia');
                screenshot('environment-quickstep');
                run(['shell', 'input', 'tap', String(Math.round((+rect[1] + +rect[3]) / 2)), String(Math.round((+rect[2] + +rect[4]) / 2))]);
                await wait(600); continue;
            }
        }
        const bounds = [...xml.matchAll(/<node\b[^>]*\bclass="android\.webkit\.WebView"[^>]*>/g)]
            .map(match => /\bbounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(match[0]))
            .find(match => match && +match[3] > +match[1] && +match[4] > +match[2]);
        if (bounds) return { x: +bounds[1], y: +bounds[2], width: +bounds[3] - +bounds[1], height: +bounds[4] - +bounds[2] };
    }
    throw new Error('当前没有可操作的前台WebView');
};
const tap = async (expression, label) => {
    const id = 'car12-' + (++sequence);
    const point = await evaluate(`(async function(){var e=${expression};if(!e)throw Error('控件缺失：${label}');if(e.disabled||e.getAttribute('aria-disabled')==='true')throw Error('控件禁用：${label}');e.scrollIntoView({block:'nearest',inline:'nearest',behavior:'auto'});var stable=0,last='',started=performance.now();for(var n=0;n<90&&stable<3;n++){await new Promise(r=>requestAnimationFrame(r));var b=e.getBoundingClientRect(),dialog=e.closest('[role="dialog"]'),opaque=!dialog||Number(getComputedStyle(dialog).opacity)>.995,key=b.x+','+b.y;stable=last===key&&opaque&&performance.now()-started>500?stable+1:0;last=key;}var r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;e.dataset.car12Target=${JSON.stringify(id)};return {x,y,viewport:{width:innerWidth,height:innerHeight},hit:stable>=3&&r.width>0&&r.height>0&&e.contains(document.elementFromPoint(x,y)),bounds:r.toJSON()};})()`);
    assert(point.hit, label + '被遮挡或在窗口外');
    // 搜索等页面会按正常行为唤出软键盘，必须以变化后的真实WebView边界换算触摸。
    if (point.viewport.width !== windowBounds.width || point.viewport.height !== windowBounds.height) windowBounds = await readBounds();
    assert.equal(point.viewport.width, windowBounds.width, '网页和原生窗口宽度必须对应');
    assert.equal(point.viewport.height, windowBounds.height, '网页和原生窗口高度必须对应');
    run(['shell', 'input', 'tap', String(Math.round(windowBounds.x + point.x)), String(Math.round(windowBounds.y + point.y))]);
    const sentAt = Date.now();
    let touched;
    do { await wait(100); touched = await evaluate(id => (window.__car12Touches ?? []).filter(item => item.target === id).at(-1), id); } while (!touched && Date.now() - sentAt < 4000);
    const recent = await evaluate(() => (window.__car12Touches ?? []).slice(-3));
    activePage?.actions.push({ label, bounds: point.bounds, trusted: touched?.trusted === true, deliveryMs: Date.now() - sentAt, actual: touched ?? null, recent });
    assert(touched?.trusted === true, label + '没有收到目标上的可信触摸');
};
const poll = async (expression, message, duration = 6000) => {
    const end = Date.now() + duration;
    do { if (await evaluate(expression)) return; await wait(150); } while (Date.now() < end);
    throw new Error(message);
};
const screenshot = name => fs.writeFileSync(path.join(output, name + '.png'), run(['exec-out', 'screencap', '-p'], { encoding: null }));

// 本轮只验设置完整页、双布局、手势、缓存与返回；不重复登录或请求在线推荐。
const selector = '[data-car-settings-window]';
const nav = id => `document.querySelector('[data-car-navigation] [data-car-action="${id}"]')`;
const checkpoint = async name => {
    const state = await evaluate(() => {
        const rect = element => element?.getBoundingClientRect().toJSON();
        const panel = document.querySelector('[data-car-settings-window]');
        return { viewport: { width: innerWidth, height: innerHeight, navWidth: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--car-nav-width'))||0, navHeight: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--car-nav-height'))||0 }, setting: panel && { role: panel.getAttribute('role'), modal: panel.getAttribute('aria-modal'), box: rect(panel) },
            layout: document.querySelector('[data-car-library-view]')?.getAttribute('data-car-library-view'), saved: localStorage.getItem('android_library_view'),
            walls: Array.from(document.querySelectorAll('[data-car-wall-canvas]')).map(e => ({ kind: e.dataset.carWallCanvas, box: rect(e), transform: getComputedStyle(e).transform })),
            cards: document.querySelectorAll('[data-grid-map-item-id],[data-folia-grid-item-id]').length,
            covers: Array.from(document.querySelectorAll('[data-grid-map-item-id] .theme-polaroid-card > .aspect-square.w-full,[data-folia-grid-item-id] .theme-polaroid-card > .aspect-square.w-full')).slice(0, 10).map(e => ({ box: rect(e), width: e.offsetWidth, height: e.offsetHeight, images: e.querySelectorAll('img').length })),
            mainLayers: document.querySelectorAll('[data-testid="player-visual-surface"] [data-visualizer-style]').length,
            homePaused: document.querySelector('[data-car-home-paused]')?.getAttribute('data-car-home-paused') };
    });
    activePage.checkpoints.push({ name, ...state }); screenshot(name); return state;
};
const page = async (name, task) => {
    activePage = { name, actions: [], checkpoints: [], errors: [], passed: false }; report.pages.push(activePage);
    try { await task(); await checkpoint(name); activePage.passed = true; }
    catch (error) { activePage.failure = error.message; screenshot(name + '-failed'); if (/CDP/.test(error.message)) throw error; }
    finally { fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify({ page: name, passed: activePage.passed, failure: activePage.failure, errors: activePage.errors.length })); activePage = null; }
};
const openSettings = async () => { if (!await evaluate(`!!document.querySelector('${selector}')`)) await tap(nav('settings'), '打开设置页面'); await poll(`!!document.querySelector('${selector}')`, '设置页未出现'); };
const showViewSetting = async () => {
    await openSettings(); await tap(`document.querySelectorAll('${selector} aside nav button')[2]`, '显示设置');
    const fold = `document.querySelector('[data-settings-row="androidLibraryView"]').closest('[data-settings-fold]').querySelector(':scope > button')`;
    if (await evaluate(`(${fold}).getAttribute('aria-expanded')==='false'`)) await tap(fold, '展开显示设置');
};
const choose = async value => {
    await showViewSetting();
    await tap(`Array.from(document.querySelectorAll('[data-settings-row="androidLibraryView"] button')).find(e=>/${value === 'grid' ? 'Vertical grid|纵向网格' : 'Cover wall|四向封面墙'}/.test(e.textContent))`, '默认方式-' + value);
    await poll(`localStorage.getItem('android_library_view')==='${value}'`, '默认方式未保存');
};
const closeSettings = async () => { await tap(`document.querySelector('${selector} header button')`, '设置页返回'); await poll(`!document.querySelector('${selector}')`, '设置页未退出'); await wait(400); };
const swipe = async (kind, dx, dy) => {
    const point = await evaluate(kind => { const e = document.querySelector(`[data-car-wall-canvas="${kind}"]`); const r = e.parentElement.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, kind);
    const before = await evaluate(kind => getComputedStyle(document.querySelector(`[data-car-wall-canvas="${kind}"]`)).transform, kind);
    run(['shell','input','swipe',String(Math.round(point.x)),String(Math.round(point.y+windowBounds.y)),String(Math.round(point.x+dx)),String(Math.round(point.y+dy+windowBounds.y)),'350']);
    await wait(500);
    const after = await evaluate(kind => getComputedStyle(document.querySelector(`[data-car-wall-canvas="${kind}"]`)).transform, kind);
    activePage.actions.push({ label: '实际四向滑动', kind, dx, dy, before, after });
};
try {
    const pid = run(['shell','pidof','io.github.weisun23.foliacar']).trim(); assert(/^\d+$/.test(pid));
    run(['forward','tcp:19229','localabstract:webview_devtools_remote_'+pid]);
    const targets = await (await fetch('http://127.0.0.1:19229/json')).json();
    const target = targets.find(t=>t.type==='page'&&t.url.startsWith('https://localhost')); assert(target);
    socket = new WebSocket(target.webSocketDebuggerUrl); await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject});
    socket.onmessage=event=>{const m=JSON.parse(String(event.data)),p=pending.get(m.id);if(p){clearTimeout(p.timer);pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result)}else if(m.method==='Runtime.exceptionThrown'){const error=m.params.exceptionDetails.exception?.description??m.params.exceptionDetails.text;report.errors.push(error);activePage?.errors.push(error)}else if(m.method==='Runtime.consoleAPICalled'&&m.params.type==='error'){const error=m.params.args.map(a=>a.description??a.value??'').join(' ');report.errors.push(error);activePage?.errors.push(error)}};
    await call('Runtime.enable');
    await poll(`!!document.querySelector('[data-car-navigation]')`, '主界面未出现',30000);
    for(let i=0;i<6&&await evaluate(`!!document.querySelector('[role="dialog"],${selector}')`);i++){run(['shell','input','keyevent','4']);await wait(400)}
    windowBounds=await readBounds(); report.windowBounds=windowBounds;
    report.device=await evaluate(`window.Capacitor.nativePromise('FoliaCar','getDeviceInfo',{})`);
    await evaluate(()=>{window.__car12Touches=[];window.__car12Pointers=[];document.addEventListener('click',e=>{const t=e.target.closest('[data-car12-target]');window.__car12Touches.push({target:t?.dataset.car12Target,trusted:e.isTrusted})},true);for(const type of ['pointerdown','pointerup'])document.addEventListener(type,e=>window.__car12Pointers.push({type,trusted:e.isTrusted}),true)});
    await page('default-home-wall',async()=>{
        await tap(nav('local'),'本地入口'); await poll(`!!document.querySelector('[data-car-library-view]')`,'首页未出现');
        const current=await evaluate(()=>({saved:localStorage.getItem('android_library_view'),view:document.querySelector('[data-car-library-view]').dataset.carLibraryView}));
        assert.equal(current.view,current.saved??'wall','默认值与保存值不一致'); report.initialView=current;
        if(current.view!=='wall'){await choose('wall');await closeSettings()}
        await poll(`!!document.querySelector('[data-car-wall-canvas="directory"]')`,'首页四向墙未出现');
        for(const [dx,dy] of [[-90,0],[90,0],[0,-60],[0,60]])await swipe('directory',dx,dy);
        const state=await checkpoint('home-wall-after-swipes'); assert(state.cards>0&&state.cards<150);
    });
    await page('collection-wall',async()=>{
        await tap(`Array.from(document.querySelectorAll('[data-grid-map-item-id] .theme-polaroid-card')).find(e=>/All Songs|全部歌曲/.test(e.textContent))`,'全部歌曲墙卡');
        await poll(`!!document.querySelector('[data-car-wall-canvas="collection"]')`,'歌曲四向墙未打开');await wait(800);
        for(const [dx,dy] of [[-90,0],[90,0],[0,-60],[0,60]])await swipe('collection',dx,dy);
        const state=await checkpoint('collection-wall-after-swipes');assert(state.cards>0&&state.cards<150);
        for(const cover of state.covers)assert(cover.height>40&&Math.abs(cover.width-cover.height)<2,'封面或占位未保持方形');
    });
    await page('settings-full-page-return',async()=>{
        const before=await evaluate(()=>getComputedStyle(document.querySelector('[data-car-wall-canvas="collection"]')).transform);
        const images=await evaluate(()=>Array.from(document.querySelectorAll('[data-folia-grid-item-id] img')).map(e=>e.src));
        await openSettings();await wait(500);const state=await checkpoint('settings-full-page');
        assert.equal(state.setting.role,'region');assert.equal(state.setting.modal,null);assert.equal(state.homePaused,'true');assert.equal(state.mainLayers,0);
        assert(Math.abs(state.setting.box.width-(state.viewport.width-state.viewport.navWidth))<2&&Math.abs(state.setting.box.height-(state.viewport.height-state.viewport.navHeight))<2,'设置未占满内容区');
        const paused=await evaluate(()=>getComputedStyle(document.querySelector('[data-car-wall-canvas="collection"]')).transform);await wait(500);assert.equal(await evaluate(()=>getComputedStyle(document.querySelector('[data-car-wall-canvas="collection"]')).transform),paused,'隐藏墙仍移动');activePage.actions.push({label:'打开设置时的墙位置',before,paused});
        await closeSettings();assert.equal(await evaluate(()=>getComputedStyle(document.querySelector('[data-car-wall-canvas="collection"]')).transform),paused,'返回丢失四向位置');
        const afterImages=await evaluate(()=>Array.from(document.querySelectorAll('[data-folia-grid-item-id] img')).map(e=>e.src));assert(images.every(src=>afterImages.includes(src)),'返回替换了已加载封面');
    });
    await page('choose-grid-default',async()=>{await choose('grid');await checkpoint('default-grid-setting');await closeSettings();await poll(`!!document.querySelector('[data-car-cover-grid]')`,'纵向网格未生效');assert.equal(await evaluate(`document.querySelectorAll('[data-car-wall-canvas]').length`),0)});
    await page('choose-wall-default',async()=>{await choose('wall');await closeSettings();await poll(`!!document.querySelector('[data-car-wall-canvas="collection"]')`,'切回四向墙失败')});
    await page('settings-main-navigation',async()=>{await openSettings();await tap(nav('local'),'设置中直接去本地');await poll(`!document.querySelector('${selector}')&&!!document.querySelector('[data-car-wall-canvas="directory"]')`,'主导航未离开设置页')});
    await page('directory-list-native-back',async()=>{await tap(`document.querySelector('[data-grid-directory-wall] button[aria-label]')`,'目录墙列表');await poll(`!!document.querySelector('[data-grid-directory-wall] [data-testid="side-panel-list"]')`,'目录列表未打开');await checkpoint('directory-list');run(['shell','input','keyevent','4']);await wait(500);await poll(`!document.querySelector('[data-grid-directory-wall] [data-testid="side-panel-list"]')&&!!document.querySelector('[data-car-wall-canvas="directory"]')`,'原生返回没有只关闭目录列表')});
    await page('save-grid-for-relaunch',async()=>{await choose('grid');await closeSettings();await poll(`!!document.querySelector('[data-car-cover-grid]')`,'保存的纵向默认未展示')});
    report.pointers=await evaluate(()=>window.__car12Pointers);assert(report.pointers.some(e=>e.type==='pointerdown'&&e.trusted)&&report.pointers.some(e=>e.type==='pointerup'&&e.trusted));
    report.finished=true;report.passed=report.errors.length===0&&report.pages.every(p=>p.passed);
}finally{socket?.close();try{run(['forward','--remove','tcp:19229'])}catch{}fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2))}
if(!report.passed)process.exitCode=1;
