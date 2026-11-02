import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

// 仅用于项目隔离AVD：暂停时系统保存的服务PendingIntent也必须兑现FGS期限；不清日志或应用数据。
const argument = (name, fallback) => process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback;
const serial = argument('--serial', 'emulator-5568');
const stage = argument('--stage', 'media-pause');
const avds = { 'emulator-5568': 'FoliaCarE2E_API29', 'emulator-5570': 'FoliaCarE2E_API34' };
assert(avds[serial] && process.env.ANDROID_HOME && /^[a-z0-9-]+$/.test(stage), '需要本项目隔离AVD与ANDROID_HOME');
const adb = path.join(process.env.ANDROID_HOME, 'platform-tools/adb.exe');
const app = 'io.github.weisun23.foliacar';
const run = args => execFileSync(adb, ['-s', serial, ...args], { encoding: 'utf8', timeout: 30000, maxBuffer: 8 * 1024 * 1024 });
assert.equal(run(['emu', 'avd', 'name']).split(/\r?\n/)[0].trim(), avds[serial]);
const output = path.resolve('release/qa/car14/foreground-service', serial, stage);
fs.mkdirSync(output, { recursive: true });
const pid = run(['shell', 'pidof', app]).trim();
assert(/^\d+$/.test(pid), '先打开隔离AVD中的Folia并保持暂停');
run(['forward', 'tcp:19229', 'localabstract:webview_devtools_remote_' + pid]);
let socket;
const report = { serial, stage, source: process.env.FOLIA_QA_SOURCE, pid, passed: false };
try {
    const targets = await (await fetch('http://127.0.0.1:19229/json')).json();
    const target = targets.find(item => item.type === 'page' && item.url.startsWith('https://localhost'));
    assert(target, '没有Folia WebView');
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    let sequence = 0;
    const pending = new Map();
    socket.onmessage = event => {
        const message = JSON.parse(String(event.data));
        const callback = pending.get(message.id);
        if (callback) { pending.delete(message.id); clearTimeout(callback.timer); callback.resolve(message); }
    };
    const evaluate = expression => new Promise((resolve, reject) => {
        const id = ++sequence;
        const timer = setTimeout(() => { pending.delete(id); reject(Error('原生回归CDP超时')); }, 20000);
        pending.set(id, { timer, resolve: message => {
            if (message.error || message.result.exceptionDetails) reject(Error(JSON.stringify(message)));
            else resolve(message.result.result.value);
        } });
        socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } }));
    });
    report.device = await evaluate("window.Capacitor.nativePromise('FoliaCar','getDeviceInfo',{})");
    const readState = "window.Capacitor.nativePromise('FoliaCar','getState',{}).then(function(s){return {playing:s.playing,playWhenReady:s.playWhenReady,position:s.position,id:s.context&&s.context.song&&s.context.song.id}})";
    report.before = await evaluate(readState);
    assert(!report.before.playing && !report.before.playWhenReady, '此回归要求暂停，不能用播放中的前台服务代替');
    report.logStart = run(['shell', "date '+%m-%d %H:%M:%S.000'"]).trim();
    fs.writeFileSync(path.join(output, 'before.log'), run(['logcat', '-d', '-v', 'threadtime']));
    const ownNotifications = text => text.split(/\r?\n/).filter(line => line.includes('NotificationRecord') && line.includes(app));
    const beforeNotifications = run(['shell', 'dumpsys', 'notification']);
    fs.writeFileSync(path.join(output, 'notifications-before.log'), beforeNotifications);
    report.mediaNotificationBefore = ownNotifications(beforeNotifications).some(line => /\bid=1001\b/.test(line));
    if (process.argv.includes('--empty-intent')) {
        report.command = run(['shell', 'am', 'start-foreground-service', '-n', app + '/.FoliaPlaybackService', '-a', 'android.intent.action.MEDIA_BUTTON']);
    } else report.command = run(['shell', 'input', 'keyevent', '127']);
    // Android10实际期限为10秒，等待20秒覆盖期限及系统生成ANR报告，期间不触摸或继续播放。
    await new Promise(resolve => setTimeout(resolve, 20000));
    const logs = run(['logcat', '-d', '-v', 'threadtime', '-T', report.logStart, '-s', 'ActivityManager', 'AndroidRuntime', 'MediaSessionService', 'MSessionService', 'FoliaPlayback']);
    fs.writeFileSync(path.join(output, 'after.log'), logs);
    fs.writeFileSync(path.join(output, 'after.png'), execFileSync(adb, ['-s', serial, 'exec-out', 'screencap', '-p']));
    assert(!logs.includes('ANR in ' + app) && !logs.includes('Process: ' + app), '系统仍报告应用ANR或崩溃，保留after.log');
    assert.equal(run(['shell', 'pidof', app]).trim(), pid, '应用进程发生重建');
    report.after = await evaluate(readState);
    assert(!report.after.playing && !report.after.playWhenReady, '修复不能为满足FGS期限强制续播');
    report.handshake = logs.includes('已完成媒体键前台启动确认');
    if (report.device.sdkInt === 29 || process.argv.includes('--empty-intent')) assert(report.handshake, '没有覆盖非前台MEDIA_BUTTON确认路径');
    const notifications = run(['shell', 'dumpsys', 'notification']);
    fs.writeFileSync(path.join(output, 'notifications.log'), notifications);
    assert(!ownNotifications(notifications).some(line => /\bid=1002\b/.test(line)), '临时通知1002仍驻留');
    report.mediaNotificationAfter = ownNotifications(notifications).some(line => /\bid=1001\b/.test(line));
    if (report.mediaNotificationBefore) assert(report.mediaNotificationAfter, '原有暂停媒体通知1001被误删');
    report.passed = true;
} catch (error) { report.error = error.stack; process.exitCode = 1; }
finally { socket?.close(); run(['forward', '--remove', 'tcp:19229']); fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2)); }
console.log(JSON.stringify(report));
