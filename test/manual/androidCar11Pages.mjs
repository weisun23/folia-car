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
const selectedPages = process.argv.includes('--pages') ? new Set(argument('--pages').split(',')) : null;
assert(/^[a-z0-9-]+$/.test(stage));
const output = path.resolve('release/qa/car11/pages', serial, stage);
fs.mkdirSync(output, { recursive: true });
const report = { serial, avd: avds[serial], stage, selectedPages: selectedPages ? [...selectedPages] : null, source: process.env.FOLIA_QA_SOURCE ?? '未提供源码身份', pages: [], errors: [], limitations: [], finished: false };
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
        const file = '/sdcard/car11-pages-' + Date.now() + '.xml';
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
    const id = 'car11-' + (++sequence);
    const point = await evaluate(`(async function(){var e=${expression};if(!e)throw Error('控件缺失：${label}');if(e.disabled||e.getAttribute('aria-disabled')==='true')throw Error('控件禁用：${label}');e.scrollIntoView({block:'nearest',inline:'nearest',behavior:'auto'});var stable=0,last='',started=performance.now();for(var n=0;n<90&&stable<3;n++){await new Promise(r=>requestAnimationFrame(r));var b=e.getBoundingClientRect(),dialog=e.closest('[role="dialog"]'),opaque=!dialog||Number(getComputedStyle(dialog).opacity)>.995,key=b.x+','+b.y;stable=last===key&&opaque&&performance.now()-started>500?stable+1:0;last=key;}var r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;e.dataset.car11Target=${JSON.stringify(id)};return {x,y,viewport:{width:innerWidth,height:innerHeight},hit:stable>=3&&r.width>0&&r.height>0&&e.contains(document.elementFromPoint(x,y)),bounds:r.toJSON()};})()`);
    assert(point.hit, label + '被遮挡或在窗口外');
    // 搜索等页面会按正常行为唤出软键盘，必须以变化后的真实WebView边界换算触摸。
    if (point.viewport.width !== windowBounds.width || point.viewport.height !== windowBounds.height) windowBounds = await readBounds();
    assert.equal(point.viewport.width, windowBounds.width, '网页和原生窗口宽度必须对应');
    assert.equal(point.viewport.height, windowBounds.height, '网页和原生窗口高度必须对应');
    run(['shell', 'input', 'tap', String(Math.round(windowBounds.x + point.x)), String(Math.round(windowBounds.y + point.y))]);
    const sentAt = Date.now();
    let touched;
    do { await wait(100); touched = await evaluate(id => (window.__car11Touches ?? []).filter(item => item.target === id).at(-1), id); } while (!touched && Date.now() - sentAt < 4000);
    const recent = await evaluate(() => (window.__car11Touches ?? []).slice(-3));
    activePage?.actions.push({ label, bounds: point.bounds, trusted: touched?.trusted === true, deliveryMs: Date.now() - sentAt, actual: touched ?? null, recent });
    assert(touched?.trusted === true, label + '没有收到目标上的可信触摸');
};
const poll = async (expression, message, duration = 6000) => {
    const end = Date.now() + duration;
    do { if (await evaluate(expression)) return; await wait(150); } while (Date.now() < end);
    throw new Error(message);
};
const screenshot = name => fs.writeFileSync(path.join(output, name + '.png'), run(['exec-out', 'screencap', '-p'], { encoding: null }));
const checkpoint = async name => {
    const state = await evaluate(() => ({
        viewport: { width: innerWidth, height: innerHeight }, root: document.getElementById('root')?.childElementCount,
        visibleArea: { left: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--car-nav-width')) || 0, bottom: innerHeight - (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--car-nav-height')) || 0) },
        nav: Array.from(document.querySelectorAll('[data-car-navigation] [aria-current="page"]')).map(e => e.dataset.carAction),
        dialogs: Array.from(document.querySelectorAll('[role="dialog"]')).map(e => ({ label: e.getAttribute('aria-label'), bounds: e.getBoundingClientRect().toJSON() })),
        horizontalOverflow: document.documentElement.scrollWidth > innerWidth + 1,
        gpuFallback: Array.from(document.querySelectorAll('[data-car-visualizer-unavailable],[data-car-background-unavailable]')).map(e => e.dataset.carVisualizerUnavailable ?? e.dataset.carBackgroundUnavailable),
        settingsLayout: (() => { const dialog = document.querySelector('[data-car-settings-window]'); const aside = dialog?.querySelector('aside'); return dialog && aside ? { dialog: dialog.getBoundingClientRect().toJSON(), aside: aside.getBoundingClientRect().toJSON() } : null; })(),
        studioHeader: (() => {
            const dialog = document.querySelector('[data-car-studio-window]');
            if (!dialog || dialog.querySelector('[role="dialog"]')) return null;
            const bounds = dialog.getBoundingClientRect();
            return { bounds: bounds.toJSON(), buttons: Array.from(dialog.querySelectorAll(':scope > header button')).filter(e => !e.disabled && e.getAttribute('aria-disabled') !== 'true').map(e => {
                const rect = e.getBoundingClientRect();
                return { label: e.getAttribute('aria-label') || e.textContent, rect: rect.toJSON(), reachable: rect.width > 0 && rect.height > 0 && rect.x >= bounds.x - 1 && rect.right <= bounds.right + 1 && e.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)) };
            }) };
        })(),
    }));
    assert(state.root > 0, '页面根内容消失');
    assert(state.dialogs.every(dialog => dialog.bounds.x >= state.visibleArea.left - 1 && dialog.bounds.right <= state.viewport.width + 1 && dialog.bounds.y >= -1 && dialog.bounds.bottom <= state.visibleArea.bottom + 1), '对话框超出导航以外的可见区域');
    if (state.settingsLayout && state.viewport.width >= 600) assert(state.settingsLayout.aside.width < state.settingsLayout.dialog.width / 2, '平板设置没有保持左侧分类');
    if (state.studioHeader) assert(state.studioHeader.buttons.every(button => button.reachable), '工作窗口标题栏存在被裁切或不可点的操作');
    activePage.checkpoints.push({ name, ...state });
    screenshot(name);
};
const back = async () => { run(['shell', 'input', 'keyevent', '4']); await wait(450); activePage?.actions.push({ label: '系统返回' }); };
const page = async (name, task) => {
    if (selectedPages && !selectedPages.has(name)) return;
    activePage = { name, actions: [], checkpoints: [], errors: [], passed: false };
    report.pages.push(activePage);
    try { await task(); await checkpoint(name); activePage.passed = true; }
    catch (error) {
        activePage.failure = error.message;
        try { screenshot(name + '-failed'); } catch {}
        if (/CDP超时/.test(error.message)) throw error;
        // 保存原失败后逐层返回，避免一个未关弹窗把后续所有页面都变成同一遮挡失败。
        for (let close = 0; close < 5 && await evaluate(`!!document.querySelector('[role="dialog"],[data-car-player-panel-surface]')`); close++) await back();
    }
    fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify({ page: name, passed: activePage.passed, failure: activePage.failure, errors: activePage.errors.length }));
    activePage = undefined;
};
const nav = id => `document.querySelector('[data-car-navigation] [data-car-action="${id}"]')`;
const settings = async () => {
    if (!await evaluate(`!!document.querySelector('.st-window[role="dialog"] aside nav')`)) {
        await tap(nav('settings'), '打开设置');
        await poll(`!!document.querySelector('.st-window[role="dialog"] aside nav')`, '设置窗口未打开');
        await wait(300);
    }
};
const settingsSection = async index => {
    await settings();
    await tap(`document.querySelectorAll('.st-window[role="dialog"] aside nav button')[${index}]`, '设置分类' + index);
    await wait(500);
};

try {
    const pid = run(['shell', 'pidof', 'io.github.weisun23.foliacar']).trim();
    assert(/^\d+$/.test(pid), '应用必须运行');
    run(['forward', 'tcp:19229', 'localabstract:webview_devtools_remote_' + pid]);
    const targets = await (await fetch('http://127.0.0.1:19229/json')).json();
    const target = targets.find(item => item.type === 'page' && item.url.startsWith('https://localhost'));
    assert(target, '找不到本项目APK页面');
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    socket.onmessage = event => {
        const message = JSON.parse(String(event.data)), entry = pending.get(message.id);
        if (entry) { clearTimeout(entry.timer); pending.delete(message.id); message.error ? entry.reject(new Error(message.error.message)) : entry.resolve(message.result); }
        else if (message.method === 'Runtime.exceptionThrown') {
            const error = message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text;
            report.errors.push(error); activePage?.errors.push(error);
        } else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
            const error = message.params.args.map(arg => arg.description ?? arg.value ?? '').join(' ');
            report.errors.push(error); activePage?.errors.push(error);
        }
    };
    await call('Runtime.enable');
    await evaluate(() => {
        window.__car11Touches = [];
        document.addEventListener('click', event => {
            const target = event.target.closest('[data-car11-target]');
            const button = event.target.closest('button,[role="option"]');
            window.__car11Touches.push({ target: target?.dataset.car11Target ?? null, trusted: event.isTrusted, tag: event.target.tagName, label: button?.getAttribute('aria-label') || button?.textContent?.slice(0, 60) || '', x: event.clientX, y: event.clientY });
            if (window.__car11Touches.length > 100) window.__car11Touches.shift();
        }, true);
    });
    const startedAt = Date.now();
    await poll(`!!document.querySelector('[data-car-navigation] [data-car-action="local"]')`, '主界面未在启动看门狗期限内出现', 30000);
    report.interfaceReadyMs = Date.now() - startedAt;
    // 连续尺寸／样式检查可能留在工作窗口中，先逐层退出，不能把背后的首页节点当成当前可用页面。
    for (let close = 0; close < 6 && await evaluate(`!!document.querySelector('[role="dialog"]')`); close++) await back();
    windowBounds = await readBounds();
    report.windowBounds = windowBounds;
    report.device = await evaluate(`window.Capacitor.nativePromise('FoliaCar','getDeviceInfo',{})`);
    // 本地夹具的所有曲目用于无账号流程；真实平台数据不会被伪造为已登录状态。
    await page('local-home', async () => { await tap(nav('local'), '本地入口'); await poll(`!!document.querySelector('[data-car-home-gallery-content]')`, '本地图库未出现'); });
    await page('local-folder-picker', async () => {
        await tap(`Array.from(document.querySelectorAll('button')).find(e=>/^Import Folder$|^导入文件夹$/i.test(e.textContent.trim()))`, '导入文件夹入口');
        await wait(500);
        const activity = run(['shell', 'dumpsys', 'activity', 'activities']);
        assert(/(?:topResumedActivity|mResumedActivity)[^\n]*documentsui/i.test(activity), '系统目录选择器未出现在前台');
        // 等系统选择器自己的控件出现，不能把Activity刚建立时的白帧当成已看过目录页。
        for (let draw = 0; draw < 3; draw++) {
            const file = '/sdcard/car11-folder-picker-' + Date.now() + '.xml';
            const dumped = run(['shell', 'uiautomator', 'dump', file]);
            if (/dumped to:/.test(dumped) && /com\.android\.documentsui:id/.test(run(['shell', 'cat', file]))) break;
            await wait(500);
        }
        screenshot('system-folder-picker');
        // 系统目录选择器的返回会逐级上行目录，直至离开选择器；不是应用内弹层的一次返回。
        for (let level = 0; level < 5; level++) {
            await back();
            const current = run(['shell', 'dumpsys', 'activity', 'activities']);
            if (!/(?:topResumedActivity|mResumedActivity)[^\n]*documentsui/i.test(current)) break;
        }
        await poll(`!document.hidden&&!!document.querySelector('[data-car-navigation]')`, '系统目录选择器返回后应用未恢复');
    });
    await page('home-workspaces', async () => {
        for (const label of ['Playlists', 'Radio', 'Explore', 'Albums', 'Folder']) {
            const expression = `Array.from(document.querySelectorAll('button')).find(e=>e.textContent.trim()===${JSON.stringify(label)}&&!e.closest('[role="dialog"]')&&!e.closest('[data-car-navigation]'))`;
            if (!await evaluate(`!!(${expression})`)) { report.limitations.push('当前首页没有工作区入口：' + label); continue; }
            await tap(expression, '首页-' + label); await wait(650); await checkpoint('home-' + label.toLowerCase());
        }
        await tap(nav('local'), '恢复本地首页');
        await poll(`!!document.querySelector('[data-car-home-gallery-content]')`, '本地首页未恢复');
    });
    await page('local-collection', async () => {
        await tap(`document.querySelector('[data-car-home-gallery-content] [data-car-cover-index="0"] button')`, '全部歌曲');
        await poll(`!!document.querySelector('[data-car-gallery-content] [data-car-cover-card]')`, '歌曲集合未出现');
        await checkpoint('collection-grid');
        await tap(`document.querySelector('[data-car-gallery-view-toggle]')`, '集合列表'); await wait(300); await checkpoint('collection-list');
        await tap(`document.querySelector('[data-car-gallery-view-toggle]')`, '集合网格');
        await tap(`document.querySelector('[data-car-gallery-fullscreen-toggle]')`, '展开集合'); await wait(300); await checkpoint('collection-expanded');
        await back();
        await poll(`document.documentElement.dataset.carGalleryFullscreen!=='true'`, '返回未退出铺满');
    });
    await page('search-local', async () => {
        await tap(nav('search'), '搜索入口');
        await evaluate(() => { const input = document.querySelector('[data-car-search-workspace] input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ''); input.dispatchEvent(new Event('input', { bubbles: true })); });
        await tap(`document.querySelector('[data-car-search-workspace] input')`, '搜索输入');
        run(['shell', 'input', 'text', 'Folia']);
        await back();
        await evaluate(() => document.querySelector('[data-car-search-workspace] input').closest('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
        await poll(`document.querySelectorAll('[data-car-search-workspace] [data-car-track-title]').length>=3`, '本地搜索没有夹具结果');
    });
    await page('favorites', async () => { await tap(nav('favorites'), '收藏入口'); await wait(500); });
    await page('player-controls', async () => {
        await tap(nav('player'), '播放入口'); await wait(500);
        if (await evaluate(`document.querySelector('[data-car-action="subtitle"]')?.getBoundingClientRect().width>0`)) {
            await tap(`document.querySelector('[data-car-action="subtitle"]')`, '字幕开关');
            await tap(`document.querySelector('[data-car-action="subtitle"]')`, '恢复字幕开关');
        } else report.limitations.push('矮横屏按既有布局收起快捷动作；通过紧凑更多按钮和歌词设置访问，未把隐藏的字幕按钮计为已点击。');
        await tap(`Array.from(document.querySelectorAll('[data-car-action="more"],[data-car-compact-more]')).find(e=>e.getBoundingClientRect().width>0)`, '更多控制');
        await poll(`!!document.querySelector('[data-car-player-panel-surface]')`, '播放详情未打开');
        await checkpoint('player-panel');
        const labels = await evaluate(() => Array.from(document.querySelectorAll('[data-car-player-panel-dock] button')).map(e => e.getAttribute('aria-label') || e.textContent.trim()));
        for (let index = 0; index < labels.length; index++) {
            await tap(`document.querySelectorAll('[data-car-player-panel-dock] button')[${index}]`, '播放详情-' + index);
            await wait(750);
            if (index === 0) assert(await evaluate(() => innerHeight <= 480 || document.querySelector('[data-car-panel-song-header] header')?.getBoundingClientRect().height >= 96), '封面页标题区高度塌陷');
            await checkpoint('player-tab-' + index);
        }
        await back();
    });
    const sections = ['accounts', 'playback', 'display', 'storage', 'car', 'help'];
    for (let index = 0; index < sections.length; index++) await page('settings-' + sections[index], async () => {
        await settingsSection(index);
        const folds = await evaluate(() => Array.from(document.querySelectorAll('.st-window [data-settings-fold] > button')).map(e => ({ text: e.textContent, open: e.getAttribute('aria-expanded') })));
        for (let fold = 0; fold < folds.length; fold++) if (folds[fold].open === 'false') {
            await tap(`document.querySelectorAll('.st-window [data-settings-fold] > button')[${fold}]`, '展开设置组-' + fold);
            await wait(200);
        }
        await evaluate(() => { const body = document.querySelector('.st-window aside')?.nextElementSibling?.querySelector('.st-scroll'); if (body) body.scrollTop = 0; });
        await wait(250);
        if (index === 4) assert(!await evaluate(() => /Always Show Window Control Buttons|Memory monitor|Desktop app only/.test(document.body.innerText)), '车机仍残留桌面设置');
    });
    await page('settings-ai-form', async () => {
        await settingsSection(2);
        const provider = `document.querySelector('[data-settings-row="aiProvider"] [role="combobox"]')`;
        const fold = `document.querySelector('[data-settings-row="aiProvider"]').closest('[data-settings-fold]').querySelector(':scope > button')`;
        if (await evaluate(`(${fold}).getAttribute('aria-expanded')==='false'`)) await tap(fold, '展开AI配置');
        await tap(provider, 'AI服务下拉框');
        await poll(`!!document.querySelector('[role="listbox"]')`, 'AI服务列表未显示');
        await checkpoint('ai-provider-dropdown');
        const selected = `document.querySelector('[role="listbox"] [role="option"][aria-selected="true"]')`;
        assert(await evaluate(`!!(${selected})`), 'AI服务列表没有当前值');
        await tap(selected, '保留原AI服务');
        assert(await evaluate(`!!document.querySelector('[data-settings-row="openaiApiKey"] input[type="password"], [data-settings-row="geminiApiKey"] input[type="password"]')`), 'AI密钥输入缺失');
        await tap(`document.querySelector('[data-settings-row="openaiApiModel"] [role="combobox"], [data-settings-row="geminiApiModel"] [role="combobox"]')`, 'AI模型下拉框');
        await poll(`!!document.querySelector('[role="listbox"]')`, 'AI模型列表未显示');
        await checkpoint('ai-model-dropdown');
        await tap(`document.querySelector('[role="listbox"] [role="option"][aria-selected="true"]')`, '保留原AI模型');
        report.limitations.push('AI表单及下拉框实际点击，未填写密钥或调用真实AI服务。');
    });
    for (const item of [
        { name: 'global-lyric-offset', pattern: 'Global Timing Offset|全局.*偏移' },
        { name: 'lyric-filter', pattern: 'Lyric Filtering|歌词过滤' },
    ]) await page(item.name, async () => {
        await settingsSection(1);
        const before = await evaluate(`document.querySelectorAll('[role="dialog"]').length`);
        await tap(`Array.from(document.querySelectorAll('.st-row')).find(e=>new RegExp(${JSON.stringify(item.pattern)}).test(e.textContent))`, item.name);
        await poll(`document.querySelectorAll('[role="dialog"]').length>${before}`, '歌词二级窗口未打开');
        await wait(650); await checkpoint(item.name + '-open'); await back();
        await poll(`!!document.querySelector('.st-window aside nav')&&document.querySelectorAll('[role="dialog"]').length===${before}`, '二级窗口返回后设置页消失或子窗口未关闭');
    });
    await page('lyrics-editor', async () => {
        await settingsSection(2);
        await tap(`Array.from(document.querySelectorAll('.st-row')).find(e=>/Lyrics Animation Adjust|歌词动画调整/.test(e.textContent))`, '歌词调整');
        await poll(`!!document.querySelector('[data-visualizer-preview-box]')`, '歌词预览未打开');
        await tap(`Array.from(document.querySelectorAll('[data-car-studio-window] [role="tab"]')).find(e=>/^(Font|字体)$/.test(e.textContent.trim()))`, '字体设置');
        await tap(`Array.from(document.querySelectorAll('[data-car-studio-window] [role="radiogroup"]')).find(e=>e.querySelector('[data-value="custom"]')).querySelector('[data-value="custom"]')`, '自定义字体');
        await poll(`!!document.querySelector('[data-car-studio-window] [role="dialog"]')`, '字体窗口未打开');
        await checkpoint('font-picker');
        await back();
        await poll(`!!document.querySelector('[data-car-studio-window]')&&!document.querySelector('[data-car-studio-window] [role="dialog"]')`, '字体窗口返回越层退出');
        for (const tab of ['Subtitle', 'Background', 'Lyrics']) {
            await tap(`Array.from(document.querySelectorAll('[data-car-studio-window] [role="tab"]')).find(e=>e.textContent.trim()===${JSON.stringify(tab)})`, '歌词设置-' + tab);
            await wait(250); await checkpoint('lyrics-settings-' + tab.toLowerCase());
        }
        const backButton = `Array.from(document.querySelectorAll('[data-car-studio-window] header button')).find(e=>/Back|返回/.test(e.getAttribute('aria-label')||''))`;
        await tap(backButton, '歌词窗口返回');
        await poll(`!document.querySelector('[data-visualizer-preview-box]')`, '歌词窗口返回没有关闭');
        assert(await evaluate(`!!document.querySelector('.st-window aside nav')`), '歌词窗口返回越层退出设置');
    });
    await page('theme-park', async () => {
        await settingsSection(2);
        await tap(`Array.from(document.querySelectorAll('.st-row')).find(e=>/Open Theme Park|主题工坊/.test(e.textContent))`, '主题工坊');
        await poll(`!!document.querySelector('[data-car-studio-window]')`, '主题工坊未打开');
        await wait(1000); await checkpoint('theme-park-open');
        const tabs = await evaluate(() => Array.from(document.querySelectorAll('[data-car-studio-window] [role="tab"]')).map(e => e.textContent.trim()));
        for (let index = 0; index < tabs.length; index++) {
            await tap(`document.querySelectorAll('[data-car-studio-window] [role="tab"]')[${index}]`, '主题工坊-' + index);
            await wait(250); await checkpoint('theme-park-tab-' + index);
        }
        await back();
        await poll(`!document.querySelector('[data-car-studio-window]')&&!!document.querySelector('.st-window aside nav')`, '主题工坊返回越层退出设置');
    });
    await page('settings-cache-confirmation', async () => {
        await settingsSection(3);
        const clear = `Array.from(document.querySelectorAll('.st-window button')).find(e=>/^(Clear All|Clear All Data|Clear all data|清除所有数据|清空所有数据|全部清除)$/.test(e.textContent.trim()))`;
        if (!await evaluate(`!!(${clear})`)) { report.limitations.push('未发现清空所有数据入口，未执行清理操作'); return; }
        await tap(clear, '清空数据确认入口'); await wait(500); await checkpoint('clear-data-confirmation');
        await tap(`Array.from(Array.from(document.querySelectorAll('[role="dialog"]')).at(-1).querySelectorAll('button')).find(e=>/^(Cancel|取消)$/.test(e.textContent.trim()))`, '取消清空数据');
    });
    await page('help-release-notes', async () => {
        await settingsSection(5);
        await tap(`document.querySelector('[data-testid="help-release-notes"]')`, '更新记录');
        await poll(`!!document.querySelector('[data-testid="release-notes-dialog"]')`, '更新记录未打开');
        await wait(1500); await checkpoint('release-notes-open'); await back();
    });
    await page('help-diagnostics-prompt', async () => {
        await settingsSection(5);
        const before = await evaluate(`document.querySelectorAll('[role="dialog"]').length`);
        await tap(`Array.from(document.querySelectorAll('.st-row')).find(e=>/Having trouble|Need help|遇到问题/.test(e.textContent))`, '问题诊断说明');
        await poll(`document.querySelectorAll('[role="dialog"]').length>${before}`, '诊断说明未打开');
        await wait(500); await checkpoint('diagnostics-prompt-open'); await back();
    });
    await page('platform-accounts', async () => {
        for (let count = 0; count < 3 && await evaluate(`!!document.querySelector('.st-window[role="dialog"] aside nav')`); count++) await back();
        await tap(`document.querySelector('[data-car-account]')`, '平台账号入口');
        await poll(`document.querySelectorAll('[role="option"][data-row]').length>0`, '平台列表未打开');
        const providers = await evaluate(() => Array.from(document.querySelectorAll('[role="option"][data-row]')).map(e => e.dataset.row));
        for (const provider of providers) {
            if (await evaluate(`document.querySelector('[role="option"][data-row="${provider}"]').getAttribute('aria-disabled')==='true'`)) {
                report.limitations.push(provider + '未配置，平台行不可选，未记为该平台登录已验证');
                continue;
            }
            await tap(`document.querySelector('[role="option"][data-row="${provider}"]')`, '平台-' + provider);
            await wait(700);
            if (provider === 'qq') {
                const method = `Array.from(document.querySelectorAll('[role="dialog"] button')).find(e=>/^QQ\\s*scan$|^QQ\\s*扫码$/.test(e.textContent.trim()))`;
                await poll(`!!(${method})`, 'QQ扫码方式入口未出现', 10000);
                await tap(method, 'QQ扫码方式');
            }
            if (!['ytm', 'youtube-music', 'spotify'].includes(provider)) {
                const until = Date.now() + 12000;
                let code;
                do { await wait(250); code = await evaluate(() => { const img = document.querySelector('[role="dialog"] img.login-code'); return Boolean(img?.complete && img.naturalWidth > 0); }); } while (!code && Date.now() < until);
                report.loginUiOutcomes ??= [];
                report.loginUiOutcomes.push({ provider, codeGenerated: code });
                if (!code) report.limitations.push(provider + '登录入口打开，但在本次12秒观察内未得到可见二维码，未计为二维码生成已验收');
            }
            await checkpoint('platform-' + provider);
        }
        report.limitations.push('平台登录页实际打开；没有真实账号确认扫码、会员权限或Spotify Client ID，未把这些功能记为已联网验收。');
        await back();
    });
    report.finished = true;
} finally {
    socket?.close();
    try { run(['forward', '--remove', 'tcp:19229']); } catch {}
    fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
}
if (report.pages.some(item => !item.passed) || report.errors.length) process.exitCode = 1;
