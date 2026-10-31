import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

// 只操作本项目隔离 AVD：检查实际 APK 的旧内核能力、页面切换及原生桥，不注入兼容补丁。
const argument = name => process.argv[process.argv.indexOf(name) + 1];
assert(process.argv.includes('--apk') && process.env.ANDROID_HOME, '需要 --apk 和 ANDROID_HOME');
const apk = path.resolve(argument('--apk'));
const serial = process.argv.includes('--serial') ? argument('--serial') : 'emulator-5568';
const avds = { 'emulator-5568': 'FoliaCarE2E_API29', 'emulator-5570': 'FoliaCarE2E_API34' };
assert(avds[serial], '只允许本项目隔离模拟器');
const adb = path.join(process.env.ANDROID_HOME, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb');
const run = (args, options = {}) => execFileSync(adb, ['-s', serial, ...args], { encoding: 'utf8', timeout: 60000, ...options });
assert.equal(run(['emu', 'avd', 'name']).split(/\r?\n/)[0].trim(), avds[serial]);
const output = path.resolve('release/qa/compatibility', path.basename(apk, '.apk'), serial);
fs.mkdirSync(output, { recursive: true });
const report = { avd: avds[serial], apk, passed: false, errors: [] };
try { report.webviewFlags = run(['shell', 'cat', '/data/local/tmp/webview-command-line']).trim(); }
catch { report.webviewFlags = ''; }
assert.match(run(['install', '-r', apk]), /Success/);
run(['shell', 'am', 'force-stop', 'io.github.weisun23.foliacar']);
const launchedAt = Date.now();
run(['shell', 'am', 'start', '-W', '-n', 'io.github.weisun23.foliacar/.MainActivity']);
await new Promise(resolve => setTimeout(resolve, 7000));
const pid = run(['shell', 'pidof', 'io.github.weisun23.foliacar']).trim();
const port = 19229;
run(['forward', 'tcp:' + port, 'localabstract:webview_devtools_remote_' + pid]);
let socket;
try {
    const targets = await (await fetch('http://127.0.0.1:' + port + '/json')).json();
    const target = targets.find(value => value.type === 'page' && value.url.startsWith('https://localhost'));
    assert(target, '必须是 APK 主页面');
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    let sequence = 0;
    const pending = new Map();
    socket.onmessage = event => {
        const message = JSON.parse(String(event.data));
        if (message.id && pending.has(message.id)) {
            const entry = pending.get(message.id); pending.delete(message.id); clearTimeout(entry.timer);
            if (message.error) entry.reject(new Error(message.error.message)); else entry.resolve(message.result);
        } else if (message.method === 'Runtime.exceptionThrown') {
            report.errors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
        } else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
            report.errors.push(message.params.args.map(value => value.description ?? value.value ?? '').join(' '));
        }
    };
    const call = (method, params = {}) => new Promise((resolve, reject) => {
        const id = ++sequence;
        const timer = setTimeout(() => { pending.delete(id); reject(new Error('CDP 超时：' + method)); }, 25000);
        pending.set(id, { resolve, reject, timer }); socket.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async expression => {
        const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
        assert(!result.exceptionDetails, result.exceptionDetails?.exception?.description ?? result.exceptionDetails?.text ?? '页面探针失败');
        return result.result.value;
    };
    await call('Runtime.enable');
    const startupExpression = `(function(){return {root:document.getElementById('root').childElementCount,text:document.body.innerText.length,userAgent:navigator.userAgent,segmenter:typeof Intl.Segmenter,clone:typeof structuredClone,uuid:typeof crypto.randomUUID}})()`;
    report.startup = await evaluate(startupExpression);
    report.startupSamples = [report.startup];
    // 使用产品自身 30 秒看门狗的期限，记录冷启动过程，避免把固定第7秒尚未挂载误判为永久失败。
    while ((!report.startup.root || !report.startup.text) && Date.now() - launchedAt < 30000) {
        await new Promise(resolve => setTimeout(resolve, 250));
        report.startup = await evaluate(startupExpression);
        report.startupSamples.push(report.startup);
    }
    report.startupElapsedMs = Date.now() - launchedAt;
    // finished 是实例 getter，不能在原型上直接读取；实际动画测试会检查返回值与真实事件。
    assert(report.startup.root > 0 && report.startup.text > 0, '启动后必须渲染主页面');
    assert.equal(report.startup.segmenter, 'function'); assert.equal(report.startup.clone, 'function'); assert.equal(report.startup.uuid, 'function');
    report.animation = await evaluate(`(async function(){var e=document.createElement('div');document.body.appendChild(e);try{var a=e.animate([{opacity:0},{opacity:1}],{duration:30,fill:'both'});if(!a.finished||typeof a.finished.then!=='function')throw new Error('Animation.finished 不可用');await a.finished;var first=a.finished;a.play();var replay=a.finished;await replay;var c=e.animate([{opacity:0},{opacity:1}],{duration:1000});var cancelled=c.finished.then(function(){return false},function(error){return error.name==='AbortError'});c.cancel();return {finished:a.playState==='finished',replay:first!==replay,cancelled:await cancelled};}finally{e.remove();}})()`);
    assert(Object.values(report.animation).every(Boolean), '动画结束、重播和取消必须保持真实语义');
    report.navigation = await evaluate(`(async function(){var wait=function(ms){return new Promise(function(resolve){setTimeout(resolve,ms)})};var folder=document.querySelector('button[aria-label="Folder"]');if(folder)folder.click();await wait(500);var card=document.querySelector('[data-grid3d-index="0"]');if(card)card.click();await wait(1500);return {root:document.getElementById('root').childElementCount,text:document.body.innerText.length};})()`);
    assert(report.navigation.root > 0 && report.navigation.text > 0, '切换目录不能清空 React 页面');
    // 提交本地搜索，验证真实应用装配确实挂载搜索界面，而不仅是模型和组件文件存在。
    report.search = await evaluate(`(async function(){var wait=function(ms){return new Promise(function(resolve){setTimeout(resolve,ms)})};var back=document.querySelector('button[aria-label="Back to Home"]');if(back)back.click();await wait(400);var folder=document.querySelector('button[aria-label="Folder"]');if(folder)folder.click();await wait(400);var input=Array.from(document.querySelectorAll('input[placeholder]')).find(function(e){return e.closest('form')&&!e.closest('section')&&e.getBoundingClientRect().width>0});if(!input)throw new Error('首页搜索入口缺失');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'Folia');input.dispatchEvent(new Event('input',{bubbles:true}));await wait(100);input.closest('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));await wait(1200);var query=document.querySelector('section input[placeholder]');var result={mounted:!!query,visible:false,value:query?query.value:null};if(query){var r=query.getBoundingClientRect();result.visible=r.width>100&&r.height>20;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(query,'');query.dispatchEvent(new Event('input',{bubbles:true}));await wait(100);var close=query.closest('section').querySelector('button[aria-label="Back to Home"]');if(close)close.click();await wait(400)}return result})()`);
    assert(report.search.mounted && report.search.visible && report.search.value === 'Folia', '本地搜索应显示可见且可输入的搜索界面');
    // 显式执行车机操作验收时，检查实际层级、触控、设置、搜索及列表往返，不能只检查节点存在。
    if (process.argv.includes('--car-operation')) {
        const operationScript = process.argv.includes('--car10') ? './androidCar10Operation.browser.js' : './androidCarOperation.browser.js';
        report.carOperation = await evaluate(fs.readFileSync(new URL(operationScript, import.meta.url), 'utf8'));
        if (report.carOperation?.pendingTap) {
            const point = report.carOperation.pendingTap;
            // 旧Android的CDP触摸合成和真实点击行为不同；使用可见WebView边界映射真实ADB触点。
            run(['shell', 'uiautomator', 'dump', '/sdcard/folia-car10-compat-ui.xml']);
            const xml = run(['shell', 'cat', '/sdcard/folia-car10-compat-ui.xml']);
            const node = [...xml.matchAll(/<node\b[^>]*\bclass="android\.webkit\.WebView"[^>]*>/g)]
                .map(match => /\bbounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(match[0]))
                .find(bounds => bounds && +bounds[3] > +bounds[1] && +bounds[4] > +bounds[2]);
            assert(node, '真实触摸前必须有可见前台WebView，不能被系统弹窗挡住');
            const x = Math.round(+node[1] + point.x * (+node[3] - +node[1]) / point.viewportWidth);
            const y = Math.round(+node[2] + point.y * (+node[4] - +node[2]) / point.viewportHeight);
            assert(x >= +node[1] && x <= +node[3] && y >= +node[2] && y <= +node[4], '真实下拉触点不得越界');
            run(['shell', 'input', 'tap', String(x), String(y)]);
            report.carOperation = await evaluate('window.__car10FinishOperation()');
        }
        assert.equal(report.carOperation.passed, true, '车机操作验收必须全部通过');
    }
    report.playerBar = await evaluate(`(function(){var bar=Array.from(document.querySelectorAll('div')).find(function(e){return e.classList.contains('z-60')&&e.classList.contains('left-1/2')});if(!bar)return null;var r=bar.getBoundingClientRect();return {x:r.x,width:r.width,viewport:innerWidth};})()`);
    if (report.playerBar) assert(report.playerBar.x >= -1 && report.playerBar.x + report.playerBar.width <= report.playerBar.viewport + 1, '播放条必须居中且位于可见视口内');
    report.native = await evaluate(`window.Capacitor.nativePromise('FoliaCar','getDeviceInfo',{})`);
    assert(Number(report.native.sdkInt) >= 24, '原生桥必须可用');
    // 超过原生启动看门狗的 30 秒后仍应停留在应用主界面。
    await new Promise(resolve => setTimeout(resolve, 23000));
    report.stable = await evaluate(`({root:document.getElementById('root').childElementCount,text:document.body.innerText.length})`);
    assert(report.stable.root > 0 && report.stable.text > 0);
    assert.deepEqual(report.errors, [], '不能有未处理异常或 React 错误日志');
    report.passed = true;
} finally {
    socket?.close();
    fs.writeFileSync(path.join(output, 'screen.png'), run(['exec-out', 'screencap', '-p'], { encoding: null }));
    fs.writeFileSync(path.join(output, 'logcat.txt'), run(['logcat', '-d', '--pid=' + pid, '-v', 'threadtime']));
    fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
    run(['forward', '--remove', 'tcp:' + port]);
    console.log(JSON.stringify({ passed: report.passed, avd: report.avd, output }));
}
