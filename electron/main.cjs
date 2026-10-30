const { app, BrowserWindow, ipcMain, session, screen, dialog, shell, nativeImage, webContents: electronWebContents, nativeTheme, safeStorage, protocol, crashReporter, net: electronNet } = require('electron');
// 必须先于其它模块加载：TEMP / TMP 里没展开的 %USERPROFILE% 会让 os.tmpdir() 变成相对路径（#690）。
for (const repair of require('./tempDirEnvironment.cjs').repairTempDirEnvironment()) {
  console.warn(`[TempDir] expanded ${repair.key}: ${repair.from} -> ${repair.to}`);
}
const fs = require('fs');
const http = require('http');
const path = require('path');
const Store = require('electron-store').default || require('electron-store');
const crypto = require('crypto');

const { createModSystem } = require('./modSystem/modSystem.cjs');
const { MOD_PROTOCOL_PRIVILEGED_SCHEME } = require('./modSystem/modProtocol.cjs');

const { applyTileMemoryBudget } = require('./tileMemoryBudget.cjs');


const { createKugouApiBridge } = require('./kugou/kugouApiBridge.cjs');
const { createExternalUrlOpener } = require('./externalUrlPolicy.cjs');
const { createSenderGuardedHandler } = require('./ipcAccessGuard.cjs');
const { createQishuiApiBridge } = require('./qishui/qishuiApiBridge.cjs');
const { createQishuiMediaPolicy } = require('./qishui/mediaCors.cjs');
const { createBodianApiBridge } = require('./bodian/bodianApiBridge.cjs');
const { createBodianMediaPolicy } = require('./bodian/mediaCors.cjs');
const { createYtmApiBridge } = require('./ytm/ytmApiBridge.cjs');
const { createYtmSandbox } = require('./ytm/sandbox.cjs');
const { YTM_AUDIO_PRIVILEGED_SCHEME, YTM_AUDIO_SCHEME } = require('./ytm/audio.cjs');
const { createSpotifyApiBridge } = require('./spotify/spotifyApiBridge.cjs');
const { SPOTIFY_AUDIO_PRIVILEGED_SCHEME, SPOTIFY_AUDIO_SCHEME } = require('./spotify/audio.cjs');
const { createQqAuthSessionRepository } = require('./qq/qqAuthSessionRepository.cjs');


const { createLocalCoverAssetStore, getLocalCoverAssetDirectory } = require('./localCoverAssets.cjs');
const { resolveCacheLimit, selectEvictions } = require('./audioCachePrune.cjs');
const { removeAudioCacheFileOfSize } = require('./audioCacheRemove.cjs');
const { createAnalysisHost } = require('./analysis/host.cjs');
const { createDebugHost, runtimeLine } = require('./debug/debugHost.cjs');
const { createCrashLog, installCrashHandlers, flushPageStorage } = require('./debug/crashLog.cjs');
const { measureLeftovers, removeDownloadedLeftovers } = require('./analysis/modelPaths.cjs');
const { resolveLinuxPasswordStore } = require('./linuxPasswordStore.cjs');
const { resolveLinuxVulkanChoice, logLinuxVulkanChoice } = require('./linuxVulkan.cjs');

const { createTranscodeService } = require('./transcode/service.cjs');
const { TRANSCODE_PROTOCOL_SCHEME } = require('./transcode/protocol.cjs');
const { createMpvRuntime } = require('./hifi/mpvRuntime.cjs');
const { createMpvRuntimeInstaller } = require('./hifi/mpvRuntimeInstaller.cjs');
const { createSourceBridge } = require('./hifi/sourceBridge.cjs');
const { createMpvSession } = require('./hifi/mpvSession.cjs');
const { registerHifiIpc } = require('./hifi/hifiIpc.cjs');
const { createPipewireProbe, collectOwnPids } = require('./hifi/pipewireProbe.cjs');
const { createApprovedMpvPathStore, isReservedHifiSettingKey } = require('./hifi/approvedMpvPath.cjs');
const { registerMprisIpc } = require('./hifi/mpris/mprisIpc.cjs');
const { sanitizeDualTheme: sanitizeGeneratedDualTheme } = require('../shared/themeSanitizer.cjs');
const {
  aiProviderLabel,
  runAiConnectionTest,
  runAiJsonCompletion,
  runGeminiThemeCompletion,
} = require('./aiTextClient.cjs');
const { registerAiModelDiscovery } = require('./ai/modelDiscoveryIpc.cjs');
const { createAiCredentialStore, isAiCredentialKey, isReservedAiCredentialKey } = require('./aiCredentialStore.cjs');
const {
  SEGMENTATION_GEMINI_SCHEMA,
  SEGMENTATION_JSON_SCHEMA,
  SEGMENTATION_MAX_OUTPUT_TOKENS,
  SEGMENTATION_SCHEMA_NAME,
  buildSegmentationSourcePrompt,
  buildSegmentationSystemPrompt,
  parseSegmentationResponse,
} = require('../shared/lyricSegmentationPrompt.cjs');
const useLinuxGraphicsDebugMode = process.env.ELECTRON_LINUX_PACKAGED_GRAPHICS === 'true';
const isAppImageRuntime =
  process.platform === 'linux' &&
  (Boolean(process.env.APPIMAGE) || Boolean(process.env.APPDIR) || useLinuxGraphicsDebugMode);
const linuxGraphicsMode =
  process.platform !== 'linux'
    ? 'system'
    : (process.env.FOLIA_LINUX_GRAPHICS_MODE || (isAppImageRuntime ? 'swiftshader' : 'system'));

// Every custom scheme must be registered in this one call: each
// registerSchemesAsPrivileged call overwrites the fetch/secure/cors scheme
// command-line switches, so a second call silently strips those privileges
// from the schemes registered earlier.
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'folia-cover',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
  {
    scheme: TRANSCODE_PROTOCOL_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
  MOD_PROTOCOL_PRIVILEGED_SCHEME,
  YTM_AUDIO_PRIVILEGED_SCHEME,
  SPOTIFY_AUDIO_PRIVILEGED_SCHEME,
]);

// Trusts only the known KuGou media CDN hostname mismatch while preserving TLS checks elsewhere.
app.on('certificate-error', (event, _webContents, requestUrl, error, _certificate, callback) => {
  let isAllowedKugouMediaRequest = false;
  try {
    const parsedUrl = new URL(requestUrl);
    isAllowedKugouMediaRequest =
      parsedUrl.protocol === 'https:' &&
      parsedUrl.hostname === 'fs.youthandroid2.kugou.com' &&
      error === 'net::ERR_CERT_COMMON_NAME_INVALID';
  } catch {
    isAllowedKugouMediaRequest = false;
  }

  if (isAllowedKugouMediaRequest) {
    event.preventDefault();
    callback(true);
    return;
  }

  callback(false);
});

// Logged once the debug host captures the console, so the decision also reaches the in-app log.
const linuxVulkan = resolveLinuxVulkanChoice({
  ozonePlatform: app.commandLine.getSwitchValue('ozone-platform'),
  graphicsMode: linuxGraphicsMode,
});

// Fix for Arch Linux / Wayland & Vulkan compatibility issues
if (process.platform === 'linux') {
  // Must run before the ready event: Chromium reads the password backend once while initialising
  // OSCrypt, and the default detection leaves unrecognised desktops without any real encryption.
  const linuxPasswordStore = resolveLinuxPasswordStore();
  if (linuxPasswordStore) {
    app.commandLine.appendSwitch('password-store', linuxPasswordStore);
  }

  if (linuxVulkan.enabled) {
    appendChromiumFeature('Vulkan');
  } else {
    app.commandLine.appendSwitch('disable-vulkan');
    appendChromiumFeature('Vulkan', 'disable-features');
  }
  app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
  app.commandLine.appendSwitch('log-level', '3');

  if (linuxGraphicsMode === 'software') {
    // Hard fallback: safest, but usually slower.
    app.disableHardwareAcceleration();
  } else if (linuxGraphicsMode === 'swiftshader') {
    // AppImage is the only runtime showing broken blur/opacity plus GPU crashes.
    // Prefer software GL here so Chromium keeps its compositor pipeline
    // without relying on the host Vulkan / GPU stack.
    app.commandLine.appendSwitch('use-gl', 'angle');
    app.commandLine.appendSwitch('use-angle', 'swiftshader');
    app.commandLine.appendSwitch('enable-unsafe-swiftshader');
  } else {
    appendChromiumFeature('WaylandWindowDecorations');
  }
}

// Chromium starts the video capture service to enumerate video inputs whenever the renderer calls
// enumerateDevices() -- which the playback settings panel must do to list audio outputs -- and does
// not release it afterwards (crbug 377749384), leaving a utility process and an OS privacy
// indicator behind. This feature adds an idle timer that shuts the video source provider down about
// a minute after the last use.
//
// The flag alone is inert: Chromium only re-checks whether the provider is still needed when a
// device-change subscription is dropped, and enumerating never schedules that check. The renderer
// therefore subscribes to `devicechange` while the device picker is open and unsubscribes when it
// closes, purely to trigger the timer -- see src/hooks/useAudioOutputDevices.ts. Removing that
// subscription re-pins the capture service for the lifetime of the process.
// Pass 'disable-features' as switchName to turn a feature off the same way.
function appendChromiumFeature(featureName, switchName = 'enable-features') {
  // base::CommandLine keeps one value per switch, so a plain appendSwitch would drop features the
  // user passed on the command line, or any appended earlier here.
  const listedFeatures = app.commandLine.getSwitchValue(switchName);
  app.commandLine.appendSwitch(
    switchName,
    listedFeatures ? `${listedFeatures},${featureName}` : featureName,
  );
}

if (process.platform === 'win32' || process.platform === 'darwin') {
  appendChromiumFeature('ReleaseVideoSourceProviderIfNotInUse');
}

// macOS: GPU 加速优化，解决 Intel Mac + AMD 独显在 Retina 屏幕下的渲染卡顿
if (process.platform === 'darwin' && process.arch === 'x64') {
  app.commandLine.appendSwitch('ignore-gpu-blocklist');
  app.commandLine.appendSwitch('use-angle', 'gl');
  app.commandLine.appendSwitch('enable-gpu-rasterization');
}

const store = new Store({ projectName: 'Folia' });
const transcodeService = createTranscodeService({
  app,
  protocol,
  net: electronNet,
  onCacheWrite: pruneMediaCache,
});
// HiFi: an mpv child plays local and Navidrome songs bit-perfectly. Main only spawns it, relays the
// main window's commands and pushes state back, with error codes and no text of its own. The
// 127.0.0.1 source bridge starts on the first load, mpv on the first load or device listing.
let hifiIpc = null;
const hifiRuntimeManifest = require('../shared/mpvRuntimeManifest.json');
const getHifiUserDataPath = () => app.getPath('userData');
const hifiSystemVersion = process.platform === 'darwin' ? process.getSystemVersion() : null;
const hifiInstaller = createMpvRuntimeInstaller({
  manifest: hifiRuntimeManifest,
  getUserDataPath: getHifiUserDataPath,
  fetchFn: (url, options) => electronNet.fetch(url, options),
  systemVersion: hifiSystemVersion,
  onProgress: progress => hifiIpc?.broadcastInstallProgress(progress),
});
const hifiRuntime = createMpvRuntime({
  manifest: hifiRuntimeManifest,
  getUserDataPath: getHifiUserDataPath,
  isInstalling: () => hifiInstaller.isInstalling(),
  systemVersion: hifiSystemVersion,
});
const hifiBridge = createSourceBridge({
  http,
  fetchFn: (url, options) => electronNet.fetch(url, options),
  requestRead: (ownerId, request) => hifiIpc.requestRead(ownerId, request),
  randomBytes: crypto.randomBytes,
});
const hifiSession = createMpvSession({
  resolveRuntime: () => hifiIpc.resolveRuntime(),
  bridge: hifiBridge,
  randomBytes: crypto.randomBytes,
  onState: state => hifiIpc?.broadcastState(state),
  onClock: update => hifiIpc?.broadcastClock(update),
  onError: event => hifiIpc?.broadcastError(event),
});
// The manual mpv path main itself got from the system file dialog. The renderer can only use or
// clear it through hifi:configure, never name a program for main to run. It lives in a file of its
// own under userData/hifi-runtime/, out of the shared store that save-settings writes.
const hifiApprovedMpvPath = createApprovedMpvPathStore({ getUserDataPath: getHifiUserDataPath });
// Linux: what PipeWire reports (pw-dump) about mpv's stream on its way to the device. Only what
// PipeWire says; whether the DAC really gets that rate is for a person to confirm on the hardware.
// Folia's own processes (main plus every Electron child) mark its own streams, such as the web
// engine's.
const hifiOutputProbe = createPipewireProbe({
  getOwnPids: () => collectOwnPids(process.pid, app.getAppMetrics()),
});
hifiIpc = registerHifiIpc({
  ipcMain,
  isTrustedSender: event => isTrustedMainWindowContents(event.sender),
  session: hifiSession,
  runtime: hifiRuntime,
  installer: hifiInstaller,
  outputProbe: hifiOutputProbe,
  dialog,
  getMainWindow: () => mainWindow,
  webContentsFromId: id => electronWebContents.fromId(id),
  getApprovedMpvPath: () => hifiApprovedMpvPath.get(),
  setApprovedMpvPath: value => hifiApprovedMpvPath.set(value),
});
// Linux: while HiFi plays, main registers MPRIS on the session bus itself. A silent keep-alive in
// the page would be a Chromium stream on the same PipeWire device, and PipeWire switches the
// device's sample rate only while nothing else plays on it (#835). Windows and macOS keep the
// keep-alive: their shared outputs never switch rates.
const hifiMpris = process.platform === 'linux'
  ? registerMprisIpc({
    ipcMain,
    isTrustedSender: event => isTrustedMainWindowContents(event.sender),
    getMainWindow: () => mainWindow,
    getArtworkDirectory: () => path.join(app.getPath('userData'), 'mpris-artwork'),
  })
  : null;
// Last resort for every way out, app.exit() included: an mpv left behind would keep playing.
process.on('exit', () => hifiSession.killSync());
// KuGou credentials stay inside the main process and are encrypted lazily after Electron is ready.
// The bridge refuses Linux's plaintext `basic_text` fallback and degrades to an in-memory session.
const kugouApiBridge = createKugouApiBridge({ store, safeStorage });
const qishuiMediaPolicy = createQishuiMediaPolicy();
const qishuiApiBridge = createQishuiApiBridge({ store, safeStorage, fetch: (url, options) => electronNet.fetch(url, options),
  onAudioSource: url => qishuiMediaPolicy.register(url),
});
const bodianMediaPolicy = createBodianMediaPolicy();
const bodianApiBridge = createBodianApiBridge({ store, safeStorage,
  onAudioSource: url => bodianMediaPolicy.register(url),
  requestFactory: (options, onResponse) => {
    const request = electronNet.request(options);
    request.on('response', onResponse);
    return request;
  },
});
// YouTube Music talks to Google from its own network partition and without a cookie jar: the
// account is carried by a request header, and stored cookies would tie the guest sessions to it.
// (The library sends one cookie of its own making, a random visitor id and the time zone, on the
// request that opens each session; nothing Google sets is kept or sent back.) Sessions exist only
// after app ready, hence the lazy lookup; like the update check, the partition follows the system
// proxy.
const ytmSandbox = createYtmSandbox({ BrowserWindow, session, isAllowed: () => Boolean(mainWindow && !mainWindow.isDestroyed()) });
let ytmNetwork = null;
const getYtmNetwork = () => {
  if (!ytmNetwork) {
    const ses = session.fromPartition('folia-ytm');
    ytmNetwork = ses.setProxy({ mode: 'system' }).catch(() => {}).then(() => ses);
  }
  return ytmNetwork;
};
const ytmApiBridge = createYtmApiBridge({ store, safeStorage,
  fetch: async (input, init) => (await getYtmNetwork()).fetch(input instanceof URL ? input.href : input, { ...init, credentials: 'omit' }),
  evaluate: code => ytmSandbox.evaluate(code),
  language: () => getMainLocaleKey(),
  // The browser window of the web sign-in runs on this folder; the bridge removes it when a
  // sign-in ends.
  signInFolder: () => path.join(app.getPath('userData'), 'ytm-sign-in'),
});
let spotifyNetwork = null;
const getSpotifyNetwork = () => {
  if (!spotifyNetwork) {
    const ses = session.fromPartition('folia-spotify');
    spotifyNetwork = ses.setProxy({ mode: 'system' }).catch(() => {}).then(() => ses);
  }
  return spotifyNetwork;
};
const spotifyApiBridge = createSpotifyApiBridge({ store, safeStorage,
  fetch: async (input, init) => (await getSpotifyNetwork()).fetch(input instanceof URL ? input.href : input, { ...init, credentials: 'omit' }),
  openExternal: url => shell.openExternal(url),
  language: () => getMainLocaleKey(),
  audioDirectory: () => path.join(getConfiguredCacheDirectory(), 'spotify'),
  onAudioKept: limitBytes => pruneMediaCache(limitBytes),
});
const qqAuthSessionRepository = createQqAuthSessionRepository({ store, safeStorage });
// AI API keys are sealed with safeStorage instead of sitting in config.json as plaintext, and never
// leave the main process: the renderer only sees AI_API_KEYS_CONFIGURED (#586).
const aiCredentials = createAiCredentialStore({ store, safeStorage });




// 仅保留基础 Electron 容器的单实例启动。
const mainProcessStartupPromise = acquireSingleInstanceLock().then(acquired => {
  if (!acquired) return 'duplicate';
  app.on('second-instance', focusMainWindow);
  return 'ready';
});

// --- Electron main process locale map ---
const APP_LOCALE_KEY = 'APP_LOCALE';
const mainLocale = {
  'zh-CN': {

    dialogImportTitle: '无法导入此文件夹',
    dialogImportMessage: '不能直接导入系统目录或常用用户目录。\n请选择一个专门存放音乐的文件夹。',
    dialogChooseOther: '选择其他文件夹',
    dialogCancel: '取消',
    crashTitle: 'Folia 遇到了问题',
    crashMessage: '程序发生了一次崩溃，日志已保存。把它发给开发者能帮助定位问题。',
    crashOpenFolder: '打开日志所在文件夹',
    crashClose: '关闭',
  },
  'zh-TW': {

    dialogImportTitle: '無法匯入此資料夾',
    dialogImportMessage: '不能直接匯入系統目錄或常用使用者目錄。\n請選擇一個專門存放音樂的資料夾。',
    dialogChooseOther: '選擇其他資料夾',
    dialogCancel: '取消',
    crashTitle: 'Folia 遇到了問題',
    crashMessage: '程式發生了一次崩潰，日誌已儲存。把它發給開發者能幫助定位問題。',
    crashOpenFolder: '開啟日誌所在資料夾',
    crashClose: '關閉',
  },
  en: {

    dialogImportTitle: 'Cannot import this folder',
    dialogImportMessage: 'Cannot directly import system or common user directories.\nPlease choose a dedicated music folder.',
    dialogChooseOther: 'Choose Another Folder',
    dialogCancel: 'Cancel',
    crashTitle: 'Folia ran into a problem',
    crashMessage: 'The app crashed and a log has been saved. Sending it to the developer helps track the problem down.',
    crashOpenFolder: 'Open Log Folder',
    crashClose: 'Close',
  },
  in: {

    dialogImportTitle: 'Tidak dapat mengimpor folder ini',
    dialogImportMessage: 'Folder sistem atau folder pengguna umum tidak dapat diimpor langsung.\nPilih folder khusus untuk menyimpan musik.',
    dialogChooseOther: 'Pilih Folder Lain',
    dialogCancel: 'Batal',
    crashTitle: 'Folia mengalami masalah',
    crashMessage: 'Aplikasi mengalami crash dan log telah disimpan. Mengirimkannya ke pengembang membantu menemukan masalahnya.',
    crashOpenFolder: 'Buka Folder Log',
    crashClose: 'Tutup',
  },
  vi: {

    dialogImportTitle: 'Không thể nhập thư mục này',
    dialogImportMessage: 'Không thể nhập trực tiếp thư mục hệ thống hoặc thư mục người dùng thông thường.\nVui lòng chọn một thư mục chuyên lưu nhạc.',
    dialogChooseOther: 'Chọn thư mục khác',
    dialogCancel: 'Hủy',
    crashTitle: 'Folia đã gặp sự cố',
    crashMessage: 'Ứng dụng đã gặp sự cố và tệp nhật ký đã được lưu. Gửi nhật ký cho nhà phát triển sẽ giúp giải quyết vấn đề.',
    crashOpenFolder: 'Mở thư mục nhật ký',
    crashClose: 'Đóng',
  },
};

// Maps an arbitrary BCP 47 tag onto one of the five locales the main process ships.
// Returns null for unsupported tags so callers can keep walking the preference list.
function normalizeMainLocaleKey(value) {
  if (typeof value !== 'string' || !value) {
    return null;
  }

  const lowered = value.toLowerCase();
  if (lowered === 'in' || lowered.startsWith('id')) {
    return 'in';
  }
  if (lowered === 'vi' || lowered.startsWith('vi-')) {
    return 'vi';
  }
  // Same script/region split the renderer applies in src/i18n/config.ts: an explicit
  // Hant / TW / HK / MO subtag means traditional, a bare `zh` stays simplified.
  if (lowered.startsWith('zh')) {
    const subtags = lowered.split('-').slice(1);
    return subtags.some(tag => tag === 'hant' || tag === 'tw' || tag === 'hk' || tag === 'mo')
      ? 'zh-TW'
      : 'zh-CN';
  }
  if (lowered.startsWith('en')) {
    return 'en';
  }
  return null;
}

function detectSystemLocaleKey() {
  const candidates = [];

  if (typeof app.getPreferredSystemLanguages === 'function') {
    try {
      candidates.push(...app.getPreferredSystemLanguages());
    } catch (error) {
      console.warn('[Electron] Failed to read preferred system languages', error);
    }
  }

  try {
    candidates.push(app.getLocale());
  } catch (error) {
    console.warn('[Electron] Failed to read app locale', error);
  }

  for (const candidate of candidates) {
    const normalized = normalizeMainLocaleKey(candidate);
    if (normalized) {
      return normalized;
    }
  }

  return 'en';
}

// The locale key the main process should speak in, honouring the app setting
// and falling back to the system locale. Split out from getMainLocale so
// modules with their own dialog copy (the mod loader) can ask for the key.
function getMainLocaleKey() {
  const stored = store.get(APP_LOCALE_KEY);
  if (stored === 'zh-CN' || stored === 'zh-TW' || stored === 'en' || stored === 'in' || stored === 'vi') {
    return stored;
  }
  return detectSystemLocaleKey();
}

function getMainLocale() {
  return mainLocale[getMainLocaleKey()];
}

// Crash reporting. Installed here rather than at the end of the file because everything below it
// runs before `ready`, and a startup failure is exactly the crash a user cannot diagnose alone.
// Writes to `logs` beside the executable where that is writable — see resolveCrashLogDir for the
// platforms where it is not, and where the reports land instead.
const crashLog = createCrashLog({
  app,
  dialog,
  shell,
  getLocale: getMainLocale,
  onLine: runtimeLine,
});
// Keep native crash dumps beside the text reports so one folder contains the evidence needed
// to identify the faulting module. Dumps stay on this machine until the user shares them.
if (crashLog.dir) {
  const crashDumpDir = path.join(crashLog.dir, 'crash-dumps');
  try {
    fs.mkdirSync(crashDumpDir, { recursive: true });
    app.setPath('crashDumps', crashDumpDir);
  } catch (error) {
    console.warn('[Crash] Could not place crash dumps beside logs', error);
  }
}
try {
  crashReporter.start({ uploadToServer: false });
} catch (error) {
  console.warn('[Crash] Native crash dumps are unavailable', error);
}

const RENDERER_CRASH_RELOAD_WINDOW_MS = 60_000;
const MAX_RENDERER_CRASH_RELOADS = 2;

// Limit automatic reloads to avoid trapping the user in a crash loop.
function shouldReloadMainRenderer(win, details) {

  const now = Date.now();
  win.__rendererCrashReloads = (win.__rendererCrashReloads || [])
    .filter(at => now - at < RENDERER_CRASH_RELOAD_WINDOW_MS);
  return win.__rendererCrashReloads.length < MAX_RENDERER_CRASH_RELOADS;
}

// A window that stays stuck after "keep waiting" is asked about again after this long: the
// `unresponsive` event itself comes once per time the window stops answering.
const UNRESPONSIVE_ASK_AGAIN_MS = 30_000;

/*
 * The main window stopped answering while mods are running: one of them may be stuck, and a
 * stuck page cannot ask anything itself. Offers to keep waiting or to reopen the window without
 * mods. "Reopen" holds for this run of the app only and writes no setting (safeStart.cjs).
 */
async function offerReopenWithoutMods(win) {
  if (win !== mainWindow || win.isDestroyed() || win.__unresponsivePrompt || !modSystem?.hasRunningMods()) {
    return;
  }
  const prompt = new AbortController();
  win.__unresponsivePrompt = prompt;
  let reopen = false;
  try {
    reopen = await modSystem.askReopenWithoutMods(win, prompt.signal);
  } catch (error) {
    console.warn('[Mods] Could not ask about the window that stopped answering', error);
  }
  win.__unresponsivePrompt = null;
  // Answering again in the meantime (the question was closed for the user), or gone.
  if (win.isDestroyed() || prompt.signal.aborted) {
    return;
  }
  if (reopen) {
    console.log('[Mods] Reopening the window without mods for this run');
    modSystem.skipForThisRun();
    // Electron's own recipe for a page that no longer answers: end its process, then load it
    // again in a new one. This is not a crash to announce or to recover from by other means.
    win.__reopeningWithoutMods = true;
    win.webContents.once('did-finish-load', () => {
      win.__reopeningWithoutMods = false;
    });
    win.webContents.forcefullyCrashRenderer();
    win.webContents.reload();
    return;
  }
  // One timer per window: a second stall inside the wait must not make the question come early.
  clearTimeout(win.__unresponsiveAskAgain);
  win.__unresponsiveAskAgain = setTimeout(() => {
    win.__unresponsiveAskAgain = null;
    if (!win.isDestroyed() && win.__stoppedAnswering) {
      void offerReopenWithoutMods(win);
    }
  }, UNRESPONSIVE_ASK_AGAIN_MS);
}

/*
 * The page of this window is no longer stuck: it answers again, or its process has ended (a crash,
 * a kill from outside, the reopen above) and there is nothing left to wait for. An open question
 * about it is taken down, and it is not asked again. Without the second case a page that crashed
 * while stuck, and was loaded again, would be asked about every 30 seconds for good: Electron
 * need not send `responsive` for a page whose process is gone.
 */
function noteWindowNotStuck(win) {
  win.__stoppedAnswering = false;
  clearTimeout(win.__unresponsiveAskAgain);
  win.__unresponsiveAskAgain = null;
  win.__unresponsivePrompt?.abort();
}

installCrashHandlers({
  app,
  crashLog,
  isRendererCrashRecovered: (details, contents) => (
    (contents === mainWindow?.webContents && mainWindow?.__reopeningWithoutMods === true)
    || (details?.reason === 'crashed' && (
      contents === mainWindow?.webContents && shouldReloadMainRenderer(mainWindow, details)
    ))
  ),
  beforeExit: () => hifiSession.killSync(),
});

let mainWindow = null;
let modSystem = null;


// Chromium's fragmented MP4 leaves the movie duration at the first fragment (#549); patch it
// from the fragment timeline once recording ends.


let pendingWindowStateSave = null;
let windowStateSaveTimer = null;
const DEFAULT_WINDOW_BOUNDS = {
  width: 1200,
  height: 800,
};
const WINDOW_STATE_SAVE_DEBOUNCE_MS = 300;
const CACHE_DIRECTORY_SETTING_KEY = 'CACHE_DIRECTORY';
// The 模型目录 earlier versions (up to 0.7.20) let the listener choose for automix's downloads. Never
// written now; read once to offer deleting what is left there, then cleared (legacy-models-*).
const LEGACY_MODELS_DIRECTORY_SETTING_KEY = 'MODELS_DIRECTORY';



// Master switch for the experimental mod system. Off by default: with it off no
// mod is discovered, activated or reachable over IPC, so the mod system costs
// nothing to anyone who has not opted in.
const MOD_SYSTEM_ENABLED_SETTING_KEY = 'MOD_SYSTEM_ENABLED';


const WINDOWS_APP_USER_MODEL_ID = 'top.izuna.foliamajor';

const WINDOW_PLAYBACK_HANDOFF_REQUEST_TIMEOUT_MS = 800;
const bundledAppIconPath = path.join(__dirname, '../build/icon.png');
const extraResourceIconPath = path.join(process.resourcesPath, 'icon.png');
const APP_ICON_PATH = fs.existsSync(bundledAppIconPath) ? bundledAppIconPath : extraResourceIconPath;
function readStoredBoolean(settingKey, fallback = false) {
  const value = store.get(settingKey);

  if (typeof value === 'boolean') {
    return value;
  }

  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true') {
      return true;
    }
    if (normalized === 'false') {
      return false;
    }
  }

  if (typeof value === 'number') {
    return value !== 0;
  }

  return fallback;
}

function getPublicSettings() {
  return {
    ...aiCredentials.toPublicSettings(store.store),





    [MOD_SYSTEM_ENABLED_SETTING_KEY]: readStoredBoolean(MOD_SYSTEM_ENABLED_SETTING_KEY, false),



    // Not a stored setting: whether always-on-top can take effect in this process at all.

  };
}


// Both models, in a child process. Registers their IPC handlers; the renderer falls back to its
// own estimators whenever they answer null, which is what the web build always gets.
// The developer debug module: the runtime log and the memory monitor, both switched from
// Settings > Developer. Created BEFORE the analysis host, which logs through it.
createDebugHost({ app, ipcMain, store, BrowserWindow });
logLinuxVulkanChoice(linuxVulkan, linuxGraphicsMode);

const analysisHost = createAnalysisHost({
  app, ipcMain, getModelsDir: getBundledModelsDirectory,
});


function getStoredWindowState() {
  const storedBounds = store.get('WINDOW_BOUNDS');
  const storedMaximized = store.get('WINDOW_IS_MAXIMIZED');

  return {
    bounds:
      storedBounds &&
        typeof storedBounds.width === 'number' &&
        typeof storedBounds.height === 'number'
        ? storedBounds
        : DEFAULT_WINDOW_BOUNDS,
    isMaximized: Boolean(storedMaximized),
  };
}

function ensureWindowBoundsVisible(bounds) {
  if (typeof bounds.x !== 'number' || typeof bounds.y !== 'number') {
    return bounds;
  }

  const displays = screen.getAllDisplays();

  if (!displays.length) {
    return bounds;
  }

  const visibleDisplay = displays.find(({ workArea }) => {
    const horizontalOverlap =
      Math.min(bounds.x + bounds.width, workArea.x + workArea.width) - Math.max(bounds.x, workArea.x);
    const verticalOverlap =
      Math.min(bounds.y + bounds.height, workArea.y + workArea.height) - Math.max(bounds.y, workArea.y);

    return horizontalOverlap > 0 && verticalOverlap > 0;
  });

  if (visibleDisplay) {
    return bounds;
  }

  const primaryWorkArea = screen.getPrimaryDisplay().workArea;

  return {
    width: Math.min(bounds.width, primaryWorkArea.width),
    height: Math.min(bounds.height, primaryWorkArea.height),
    x: primaryWorkArea.x + Math.max(0, Math.floor((primaryWorkArea.width - Math.min(bounds.width, primaryWorkArea.width)) / 2)),
    y: primaryWorkArea.y + Math.max(0, Math.floor((primaryWorkArea.height - Math.min(bounds.height, primaryWorkArea.height)) / 2)),
  };
}

function persistWindowStateSnapshot(snapshot) {
  if (!snapshot) {
    return;
  }

  const nextState = {
    WINDOW_IS_MAXIMIZED: snapshot.isMaximized,
  };

  if (!snapshot.isMaximized && snapshot.bounds) {
    nextState.WINDOW_BOUNDS = snapshot.bounds;
  }

  store.set(nextState);
}

function clearWindowStateSaveTimer() {
  if (windowStateSaveTimer) {
    clearTimeout(windowStateSaveTimer);
    windowStateSaveTimer = null;
  }
}

function saveWindowState(win, options = {}) {
  if (!win || win.isDestroyed()) {
    return;
  }

  const isMaximized = win.isMaximized();
  const snapshot = {
    isMaximized,
    bounds: isMaximized ? null : win.getBounds(),
  };

  if (options.deferred) {
    pendingWindowStateSave = snapshot;
    clearWindowStateSaveTimer();
    windowStateSaveTimer = setTimeout(() => {
      persistWindowStateSnapshot(pendingWindowStateSave);
      pendingWindowStateSave = null;
      windowStateSaveTimer = null;
    }, WINDOW_STATE_SAVE_DEBOUNCE_MS);
    return;
  }

  pendingWindowStateSave = null;
  clearWindowStateSaveTimer();
  persistWindowStateSnapshot(snapshot);
}

function isMainWindowFullscreen(win) {
  return win.isFullScreen();
}

function setMainWindowFullscreen(win, fullscreen) {

  win.setFullScreen(fullscreen);
}

function getDefaultCacheDirectory() {
  return path.join(app.getPath('userData'), 'media-cache');
}

function getConfiguredCacheDirectory() {
  const configured = store.get(CACHE_DIRECTORY_SETTING_KEY);
  return typeof configured === 'string' && configured.trim().length > 0
    ? configured
    : getDefaultCacheDirectory();
}

// The models ship inside the installer - Beat This! final0 and htdemucs, the WebGPU exports both
// runtimes read (electron/analysis/modelPaths.cjs) - and are read from there alone. Earlier versions
// downloaded them, or older forms of them, into userData/models; those copies are deleted once at
// startup (removeDownloadedLeftovers), as nothing reads them any more.
function getDownloadedModelsDirectory() {
  return path.join(app.getPath('userData'), 'models');
}

function getBundledModelsDirectory() {
  return path.join(app.isPackaged ? process.resourcesPath : path.join(__dirname, '..'), 'models');
}

function getAudioCacheDirectory() {
  return path.join(getConfiguredCacheDirectory(), 'audio');
}

function getCoverCacheDirectory() {
  return path.join(getConfiguredCacheDirectory(), 'cover');
}

const localCoverAssetStore = createLocalCoverAssetStore({
  getDirectory: () => getLocalCoverAssetDirectory(app.getPath('userData')),
  createThumbnail: async (source, requestedSize) => {
    const image = nativeImage.createFromBuffer(source);
    if (image.isEmpty()) return null;
    const dimensions = image.getSize();
    const longestEdge = Math.max(dimensions.width, dimensions.height);
    if (longestEdge <= requestedSize) return null;
    const scale = requestedSize / longestEdge;
    const resized = image.resize({
      width: Math.max(1, Math.round(dimensions.width * scale)),
      height: Math.max(1, Math.round(dimensions.height * scale)),
      quality: 'good',
    });
    return { data: resized.toJPEG(84), mimeType: 'image/jpeg' };
  },
});

function getAudioCacheBaseName(cacheKey) {
  return crypto.createHash('sha256').update(cacheKey).digest('hex');
}

function getAudioCachePaths(cacheKey) {
  const baseName = getAudioCacheBaseName(cacheKey);
  const directory = getAudioCacheDirectory();

  return {
    directory,
    dataPath: path.join(directory, `${baseName}.bin`),
    metaPath: path.join(directory, `${baseName}.json`),
  };
}

function getCoverCachePaths(cacheKey) {
  const baseName = getAudioCacheBaseName(cacheKey);
  const directory = getCoverCacheDirectory();

  return {
    directory,
    dataPath: path.join(directory, `${baseName}.bin`),
    metaPath: path.join(directory, `${baseName}.json`),
  };
}

function focusMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }

  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }

  mainWindow.show();
  mainWindow.focus();

}


// Retries the single-instance lock for a short window during a relaunch race
// (FOLIA_RELAUNCH=1): the old instance has just called app.exit() and is about to
// release the lock, so a fresh process may need a few attempts before it wins it.
function acquireSingleInstanceLock() {
  if (app.requestSingleInstanceLock()) {
    return true;
  }
  if (process.env.FOLIA_RELAUNCH !== '1') {
    return false; // ordinary second launch: behave as before (focus existing instance and quit)
  }
  const deadline = Date.now() + 10_000;
  return new Promise((resolve) => {
    const attempt = () => {
      if (app.requestSingleInstanceLock()) {
        return resolve(true);
      }
      if (Date.now() >= deadline) {
        return resolve(false);
      }
      setTimeout(attempt, 500);
    };
    attempt();
  });
}

async function ensureSystemProxySession() {
  const ses = session.defaultSession;
  await ses.setProxy({ mode: 'system' });
  await ses.forceReloadProxyConfig();
  await ses.closeAllConnections();
  return ses;
}

function isFileSystemPermission(permission) {
  return permission === 'fileSystem' || permission === 'filesystem';
}

function isFontAccessPermission(permission) {
  return permission === 'local-fonts';
}

function isClipboardWritePermission(permission) {
  return permission === 'clipboard-sanitized-write';
}

function isSpeakerSelectionPermission(permission) {
  return permission === 'speaker-selection';
}

function isAudioMediaPermission(permission, details) {
  if (permission !== 'media') {
    return false;
  }

  const mediaType = details?.mediaType;
  return mediaType === 'audio' || mediaType === 'unknown' || typeof mediaType === 'undefined';
}

function isAllowedMainWindowPermission(permission, details) {
  return (
    isFileSystemPermission(permission) ||
    isFontAccessPermission(permission) ||
    isClipboardWritePermission(permission) ||
    isSpeakerSelectionPermission(permission) ||
    isAudioMediaPermission(permission, details) ||
    permission === 'unknown'
  );
}

function isTrustedMainWindowContents(webContents) {
  return Boolean(
    mainWindow &&
    !mainWindow.isDestroyed() &&
    webContents &&
    webContents.id === mainWindow.webContents.id
  );
}


function getMainWindowUrl() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return '';
  }

  return mainWindow.webContents.getURL() || '';
}

function normalizeOrigin(value) {
  if (!value) {
    return '';
  }

  try {
    return new URL(value).origin;
  } catch {
    return '';
  }
}

function isTrustedMainWindowRequest(webContents, requestingOrigin, details) {
  if (isTrustedMainWindowContents(webContents)) {
    return true;
  }

  const mainWindowUrl = getMainWindowUrl();
  const mainWindowOrigin = normalizeOrigin(mainWindowUrl);
  const requestOrigin = normalizeOrigin(requestingOrigin);
  const requestUrlOrigin = normalizeOrigin(details?.requestingUrl);

  if (!mainWindowOrigin) {
    return false;
  }

  return requestOrigin === mainWindowOrigin || requestUrlOrigin === mainWindowOrigin;
}

function setupFileSystemAccessPermissionHandlers() {
  const ses = session.defaultSession;

  ses.setPermissionCheckHandler((webContents, permission, requestingOrigin, details) => {
    const trustedMainWindow = isTrustedMainWindowRequest(webContents, requestingOrigin, details);
    const allowedPermission = isAllowedMainWindowPermission(permission, details);

    if (!trustedMainWindow || !allowedPermission) {
      return false;
    }

    return true;
  });

  ses.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const trustedMainWindow = isTrustedMainWindowRequest(webContents, details?.requestingUrl, details);
    const allowedPermission = isAllowedMainWindowPermission(permission, details);

    if (!trustedMainWindow || !allowedPermission) {
      return callback(false);
    }

    callback(true);
  });
}

function setupCorsBypassHandlers() {
  const ses = session.defaultSession;

  const getKugouMediaRequestInfo = details => {
    const parsedUrl = new URL(details.url);
    const isMediaRequest = details.resourceType === 'media' || parsedUrl.hostname.startsWith('fs.');
    return isMediaRequest ? {
      protocol: parsedUrl.protocol,
      hostname: parsedUrl.hostname,
      resourceType: details.resourceType,
    } : null;
  };
  ses.webRequest.onHeadersReceived((details, callback) => {
    const responseHeaders = { ...details.responseHeaders };
    const originUrl = details.url;

    let isTargetDomain = false;
    try {
      const parsedUrl = new URL(originUrl);
      const hostname = parsedUrl.hostname;
      isTargetDomain =
        hostname === 'qq.com' ||
        hostname.endsWith('.qq.com') ||
        hostname === 'y.gtimg.cn' ||
        hostname === 'kugou.com' ||
        hostname.endsWith('.kugou.com') ||
        // Bodian audio and cover CDNs may omit CORS headers needed by Web Audio and canvas/WebGL.
        bodianMediaPolicy.allows(details) || qishuiMediaPolicy.allows(details);
    } catch (error) {
      isTargetDomain = false;
    }

    if (isTargetDomain) {
      removeCorsResponseHeaders(responseHeaders);
      responseHeaders['Access-Control-Allow-Origin'] = ['*'];
      responseHeaders['Access-Control-Allow-Headers'] = ['*'];
      responseHeaders['Access-Control-Allow-Methods'] = ['GET, POST, OPTIONS, PUT, DELETE'];
    }

    callback({ cancel: false, responseHeaders });
  });

  ses.webRequest.onBeforeRedirect(details => { bodianMediaPolicy.followRedirect(details); qishuiMediaPolicy.followRedirect(details); });

  ses.webRequest.onErrorOccurred({ urls: ['*://*.kugou.com/*'] }, details => {
    const requestInfo = getKugouMediaRequestInfo(details);
    if (!requestInfo) return;
    if (requestInfo.resourceType === 'media' && details.error === 'net::ERR_FAILED') return;
    console.warn('[KuGouMedia] request:error', {
      ...requestInfo,
      error: details.error,
    });
  });
}

function removeCorsResponseHeaders(responseHeaders) {
  for (const headerName of Object.keys(responseHeaders)) {
    const normalizedHeaderName = headerName.toLowerCase();
    if (
      normalizedHeaderName === 'access-control-allow-origin' ||
      normalizedHeaderName === 'access-control-allow-headers' ||
      normalizedHeaderName === 'access-control-allow-methods'
    ) {
      delete responseHeaders[headerName];
    }
  }
}

function isAllowedLyricProxyHost(hostname) {
  return (
    hostname === 'qq.com' ||
    hostname.endsWith('.qq.com') ||
    hostname === 'y.gtimg.cn' ||
    hostname === 'kugou.com' ||
    hostname.endsWith('.kugou.com') ||
    hostname === 'kgimg.com' ||
    hostname.endsWith('.kgimg.com') ||
    hostname === 'api.amll.dev'
  );
}

// AMLL TTML DB 官方 API（#515）。UA 由渲染进程按构建信息拼好放在请求头里，这里原样转发。
const AMLL_API_TIMEOUT_MS = 5000;

function isAmllDbHost(hostname) {
  return hostname === 'api.amll.dev';
}

async function proxyLyricRequest(targetUrlStr, init = {}) {
  const targetUrl = new URL(targetUrlStr);
  const hostname = targetUrl.hostname;
  const isAmllDbRequest = isAmllDbHost(hostname);

  if (!isAllowedLyricProxyHost(hostname)) {
    throw new Error(`Forbidden lyric proxy host: ${hostname}`);
  }

  if (isAmllDbRequest) {
    console.log(`[AMLL Proxy] ${typeof init?.method === 'string' ? init.method : 'GET'} ${targetUrl.toString()}`);
  }

  const headers = new Headers(init?.headers || {});
  headers.delete('host');
  headers.delete('connection');
  headers.delete('content-length');
  headers.delete('origin');
  headers.delete('referer');

  const response = await fetch(targetUrl.toString(), {
    method: typeof init?.method === 'string' ? init.method : 'GET',
    headers,
    body: init?.body,
    ...(isAmllDbRequest ? { signal: AbortSignal.timeout(AMLL_API_TIMEOUT_MS) } : {}),
  });

  if (isAmllDbRequest) {
    console.log(`[AMLL Proxy] Response ${response.status} ${targetUrl.toString()}`);
  }

  const normalizedHeaders = {};
  for (const [key, value] of response.headers.entries()) {
    normalizedHeaders[key] = value;
  }

  return {
    ok: response.ok,
    status: response.status,
    statusText: response.statusText,
    headers: normalizedHeaders,
    bodyText: await response.text(),
  };
}

function normalizeDebugSelector(selector) {
  if (typeof selector !== 'string') {
    return '';
  }

  return selector.trim().slice(0, 512);
}

async function withMainWindowDebugger(task) {
  if (!mainWindow || mainWindow.isDestroyed()) {
    throw new Error('Main window is not available.');
  }

  const { debugger: webDebugger } = mainWindow.webContents;
  const attachedHere = !webDebugger.isAttached();

  if (attachedHere) {
    webDebugger.attach('1.3');
  }

  try {
    await webDebugger.sendCommand('DOM.enable');
    await webDebugger.sendCommand('CSS.enable');
    return await task(webDebugger);
  } finally {
    if (attachedHere && webDebugger.isAttached()) {
      webDebugger.detach();
    }
  }
}

async function getRenderedFontReport(selector) {
  const normalizedSelector = normalizeDebugSelector(selector);

  if (!normalizedSelector) {
    throw new Error('A non-empty CSS selector is required.');
  }

  if (!mainWindow || mainWindow.isDestroyed()) {
    throw new Error('Main window is not available.');
  }

  const elementSummary = await mainWindow.webContents.executeJavaScript(`
    (() => {
      const element = document.querySelector(${JSON.stringify(normalizedSelector)});
      if (!element) {
        return null;
      }

      const style = window.getComputedStyle(element);
      return {
        selector: ${JSON.stringify(normalizedSelector)},
        tagName: element.tagName,
        className: element.className || '',
        textSample: (element.textContent || '').trim().slice(0, 160),
        declaredFontFamily: style.fontFamily,
        declaredFontSize: style.fontSize,
        declaredFontWeight: style.fontWeight,
      };
    })()
  `, true);

  if (!elementSummary) {
    throw new Error(`No element matched selector: ${normalizedSelector}`);
  }

  const platformFonts = await withMainWindowDebugger(async (webDebugger) => {
    const { root } = await webDebugger.sendCommand('DOM.getDocument', { depth: -1 });
    const { nodeId } = await webDebugger.sendCommand('DOM.querySelector', {
      nodeId: root.nodeId,
      selector: normalizedSelector,
    });

    if (!nodeId) {
      throw new Error(`No element matched selector: ${normalizedSelector}`);
    }

    const result = await webDebugger.sendCommand('CSS.getPlatformFontsForNode', { nodeId });
    return Array.isArray(result.fonts) ? result.fonts : [];
  });

  return {
    ...elementSummary,
    platformFonts,
  };
}

async function fetchWithOptionalSystemProxy(url, options, useSystemProxy) {
  if (!useSystemProxy) {
    return fetch(url, options);
  }

  const ses = await ensureSystemProxySession();
  const proxy = await ses.resolveProxy(typeof url === 'string' ? url : url.url);
  console.log('[AI Proxy] resolved proxy for request:', proxy);
  return ses.fetch(url, options);
}

// External links are restricted to http(s) before reaching shell.openExternal: any other scheme
// would be handed to the OS as a protocol launch (file:// opens local paths, ms-settings: reaches
// system panes, anything else depends on what the machine has registered). Scope, stated plainly:
// this limits what an untrusted URL can trigger once a renderer is compromised or a compromised
// surface feeds strings here - it is not privilege escalation by itself, and the registered protocol
// handlers decide the impact. Every in-app caller passes a plain https URL, so the allowlist costs
// nothing. The validation and the opener live in externalUrlPolicy.cjs so both can be loaded and
// tested without starting the app; this file wires the production shell into that factory.
const openExternalUrl = createExternalUrlOpener({
  openExternal: (resolved) => shell.openExternal(resolved),
  // 不把被拒的字符串写进日志：它本身就是不可信内容。
  onBlocked: () => console.warn('[main] blocked openExternal for a non-http(s) URL'),
});

function getGeminiResponseSchema() {
  return {
    type: 'OBJECT',
    properties: {
      light: {
        type: 'OBJECT',
        description: 'Theme optimized for light/daylight mode',
        properties: {
          name: { type: 'STRING', description: 'A creative name for this light theme in Chinese, strictly limited to 10 characters or less' },
          description: { type: 'STRING', description: 'A creative 1-sentence description of the mood or visual concept in Chinese, strictly limited to 15 to 30 Chinese characters' },
          backgroundColor: { type: 'STRING', description: 'Hex code for light background (whites, creams, pastels)' },
          primaryColor: { type: 'STRING', description: 'Hex code for main text (dark color for contrast)' },
          accentColor: { type: 'STRING', description: 'Hex code for highlighted text/effects' },
          secondaryColor: { type: 'STRING', description: 'Hex code for secondary elements (must contrast with light bg)' },
          wordColors: {
            type: 'ARRAY',
            description: 'List of exact emotional standalone words from the source text and their specific colors; Latin-script words must not contain punctuation or spaces',
            items: {
              type: 'OBJECT',
              properties: {
                word: { type: 'STRING' },
                color: { type: 'STRING' },
              },
              required: ['word', 'color'],
            },
          },
          lyricsIcons: {
            type: 'ARRAY',
            description: 'List of Lucide icon names related to the source text',
            items: { type: 'STRING' }
          },
        },
        required: ['name', 'backgroundColor', 'primaryColor', 'accentColor', 'secondaryColor'],
      },
      dark: {
        type: 'OBJECT',
        description: 'Theme optimized for dark/midnight mode',
        properties: {
          name: { type: 'STRING', description: 'A creative name for this dark theme in Chinese, strictly limited to 10 characters or less' },
          description: { type: 'STRING', description: 'A creative 1-sentence description of the mood or visual concept in Chinese, strictly limited to 15 to 30 Chinese characters' },
          backgroundColor: { type: 'STRING', description: 'Hex code for dark background (deep colors)' },
          primaryColor: { type: 'STRING', description: 'Hex code for main text (light color for contrast)' },
          accentColor: { type: 'STRING', description: 'Hex code for highlighted text/effects' },
          secondaryColor: { type: 'STRING', description: 'Hex code for secondary elements (must contrast with dark bg)' },
          wordColors: {
            type: 'ARRAY',
            description: 'List of exact emotional standalone words from the source text and their specific colors; Latin-script words must not contain punctuation or spaces',
            items: {
              type: 'OBJECT',
              properties: {
                word: { type: 'STRING' },
                color: { type: 'STRING' },
              },
              required: ['word', 'color'],
            },
          },
          lyricsIcons: {
            type: 'ARRAY',
            description: 'List of Lucide icon names related to the source text',
            items: { type: 'STRING' }
          },
        },
        required: ['name', 'backgroundColor', 'primaryColor', 'accentColor', 'secondaryColor'],
      },
    },
    required: ['light', 'dark'],
  };
}

const THEME_JSON_SCHEMA_NAME = 'dual_theme';
// What the theme's answer needs. Attempts that cannot switch reasoning off get room for it on top
// (shared/ai/aiTasks.mjs), so this no longer depends on the provider.
const THEME_MAX_OUTPUT_TOKENS = 8192;
const THEME_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    light: {
      type: 'object',
      additionalProperties: false,
      description: 'Theme optimized for light/daylight mode',
      properties: {
        name: { type: 'string', description: 'A creative name for this light theme in Chinese, strictly limited to 10 characters or less' },
        description: { type: 'string', description: 'A creative 1-sentence description of the mood or visual concept in Chinese, strictly limited to 15 to 30 Chinese characters' },
        backgroundColor: { type: 'string', description: 'Hex code for light background' },
        primaryColor: { type: 'string', description: 'Hex code for main text (dark)' },
        accentColor: { type: 'string', description: 'Hex code for highlighted text/effects' },
        secondaryColor: { type: 'string', description: 'Hex code for secondary elements' },
        wordColors: {
          type: 'array',
          description: 'List of exact emotional standalone words from the source text and their specific colors; Latin-script words must not contain punctuation or spaces',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              word: { type: 'string' },
              color: { type: 'string' },
            },
            required: ['word', 'color'],
          },
        },
        lyricsIcons: {
          type: 'array',
          description: 'List of Lucide icon names related to the source text',
          items: { type: 'string' }
        },
      },
      required: ['name', 'description', 'backgroundColor', 'primaryColor', 'accentColor', 'secondaryColor', 'wordColors', 'lyricsIcons'],
    },
    dark: {
      type: 'object',
      additionalProperties: false,
      description: 'Theme optimized for dark/midnight mode',
      properties: {
        name: { type: 'string', description: 'A creative name for this dark theme in Chinese, strictly limited to 10 characters or less' },
        description: { type: 'string', description: 'A creative 1-sentence description of the mood or visual concept in Chinese, strictly limited to 15 to 30 Chinese characters' },
        backgroundColor: { type: 'string', description: 'Hex code for dark background' },
        primaryColor: { type: 'string', description: 'Hex code for main text (light)' },
        accentColor: { type: 'string', description: 'Hex code for highlighted text/effects' },
        secondaryColor: { type: 'string', description: 'Hex code for secondary elements' },
        wordColors: {
          type: 'array',
          description: 'List of exact emotional standalone words from the source text and their specific colors; Latin-script words must not contain punctuation or spaces',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              word: { type: 'string' },
              color: { type: 'string' },
            },
            required: ['word', 'color'],
          },
        },
        lyricsIcons: {
          type: 'array',
          description: 'List of Lucide icon names related to the source text',
          items: { type: 'string' }
        },
      },
      required: ['name', 'description', 'backgroundColor', 'primaryColor', 'accentColor', 'secondaryColor', 'wordColors', 'lyricsIcons'],
    },
  },
  required: ['light', 'dark'],
};

function buildThemeSystemPrompt(includeSchemaText = false) {
  const instructionPrompt = `Analyze the mood of the provided song source text and generate TWO visual theme configurations for a music player - one for LIGHT mode and one for DARK mode.

DUAL THEME REQUIREMENTS:
1. Generate TWO complete themes: one optimized for LIGHT/DAYLIGHT mode, one for DARK/MIDNIGHT mode.
2. Both themes should capture the SAME emotional essence of the source text, but with appropriate color palettes for their respective modes.
3. The theme names must be in Chinese and strictly limited to 10 characters or less. They should reflect both the mood AND the mode (e.g., "忧郁破晓" for light, "忧郁子夜" for dark).
4. The theme description must be a brief, emotional sentence in Chinese (strictly limited to 15 to 30 Chinese characters) reflecting a stream-of-consciousness style with youth and literary characteristics, capturing a listener's immediate emotional reaction to this song. Do not write formal analytical text. Must be written from a first-person listener perspective.
   GUIDELINES FOR THE EXPRESSIVE STYLE:
   - Stream of Consciousness & Literary Vibe: Emphasize poetic, reflective, or introspective thoughts (e.g., emotional connection, existential thoughts, quiet solitude).
   - Youth & Nostalgia: Associate the mood with nostalgic memories of youth, dreams, seasons, or romantic longing.
   - Spatial & Situational Synesthesia: Translate the music's vibe into a vivid situation, atmosphere, weather, or imagery (e.g., summer breeze, starry sky, quiet room).
   Examples for reference: "戴上耳机的那一刻，喧嚣的世界瞬间消失了。", "然后，这份爱编织了太阳和所有星星", "你的世界，也包括我在内吗？", "微醺的夏夜吹拂过一阵海风。", "青春是一种眺望的姿态！", "仿佛回到了那个满是汽水味和单车后座的夏天。"。

SOURCE MODE:
1. If 'Pure instrumental' is yes, the source text below is the song title of a pure instrumental track, not lyrics.
2. If 'Pure instrumental' is no, the source text below is a lyrics snippet.
3. Base your mood inference only on the provided source text.

COLOR & THEME GENERATION WORKFLOW:
1. First, identify 10-20 key emotional standalone words from the source text that represent the core mood and atmosphere of the song.
2. Assign a specific, representative color to each of these key emotional standalone words under 'wordColors'.
3. Based on the emotional direction and colors of these identified words, construct the overall color palettes (backgroundColor, primaryColor, secondaryColor, accentColor) for the light and dark themes.
4. Coordinated Colors: The colors assigned in 'wordColors' must be designed in coordination and harmony with the overall color schemes of the themes.

LIGHT THEME RULES:
- Use LIGHT backgrounds. Avoid defaulting to pure white background for every light theme. Generate diverse and rich light-colored backgrounds (e.g., warm creams, soft pastel blues, pale sage greens, gentle peach, warm sands, pale lavenders) that directly match the song's mood.
- Ensure text/icons are dark enough for contrast, but avoid defaulting to pure black (#000000). Generate a very dark tone that coordinates with the background color's hue (e.g., deep navy, dark charcoal, dark plum).
- 'accentColor' must be visible against the light background.

DARK THEME RULES:
- Use DARK backgrounds. Avoid generic pure black backgrounds; use rich, diverse dark colors (e.g., deep midnight blue, dark forest green, charcoal gray, dark plum, deep chocolate, burgundy) matching the song's mood.
- Ensure text/icons are light enough for contrast, but avoid defaulting to pure white (#ffffff). Generate a very bright, soft tone that coordinates with the background color's hue (e.g., soft sky blue, pale mint green, light warm cream).
- 'accentColor' must contrast with the dark background and should be creatively derived from the song's specific mood (e.g., soft blues, mint greens, warm corals, lavender, pale gold) rather than defaulting to generic bright yellow.

SHARED RULES FOR BOTH THEMES:
1. 'secondaryColor': MUST have sufficient contrast against 'backgroundColor'.
2. 'wordColors' and 'lyricsIcons' should be the SAME for both themes (they represent the source text's meaning).

IMPORTANT for 'wordColors':
1. Extract 10-20 emotional standalone words. For Latin-script text, each 'word' MUST be one complete word only, not a phrase.
2. CRITICAL: Do NOT include punctuation, apostrophes, curly quotes, hyphens, or spaces in Latin-script 'word' values. Use clean whole words like "train", "gone", "hidden", "cities"; do NOT return "train’s gone", "well-hidden", "set me free", or "shun the light".
3. Avoid function words such as articles, prepositions, pronouns, particles, and auxiliaries (for example: the, a, an, to, me, and, of, in, on).
4. For CJK lyrics, short meaningful semantic terms may contain multiple CJK characters, but do not select single particles unless they are emotionally meaningful.
5. The 'word' field MUST match text from the source snippet after removing surrounding punctuation. If the pure-instrumental title is very short, using the exact full title as a phrase is allowed.

IMPORTANT for 'lyricsIcons':
1. Identify 3-5 visual concepts/objects mentioned in or strongly implied by the source text.
2. Return them as valid Lucide React icon names (PascalCase).`;

  const schemaPrompt = includeSchemaText ? `
Response MUST be a valid JSON object. Do not include markdown formatting like \`\`\`json. Just the raw JSON.

JSON Schema:
${JSON.stringify(THEME_JSON_SCHEMA, null, 2)}` : '';

  return `${instructionPrompt}${schemaPrompt}`;
}

function buildThemeSourcePrompt(snippet, isPureMusic, songTitle) {
  return `Pure instrumental: ${isPureMusic ? 'yes' : 'no'}
${isPureMusic && songTitle ? `Song title: ${songTitle}\n` : ''}Source snippet:
${snippet}`;
}

const fsp = fs.promises;

async function ensureAudioCacheDirectory() {
  await fsp.mkdir(getAudioCacheDirectory(), { recursive: true });
}

async function hasAudioCacheEntry(cacheKey) {
  const { dataPath } = getAudioCachePaths(cacheKey);

  try {
    await fsp.access(dataPath, fs.constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

async function readAudioCacheEntry(cacheKey) {
  const { dataPath, metaPath } = getAudioCachePaths(cacheKey);

  try {
    const [dataBuffer, rawMeta] = await Promise.all([
      fsp.readFile(dataPath),
      fsp.readFile(metaPath, 'utf-8').catch(() => null),
    ]);

    // Mark it as recently used, so pruning evicts by last play rather than by first download.
    // Access time would say this without a write, but Windows ships with atime updates off, so
    // the only field that survives a round trip is the one we set ourselves.
    const now = new Date();
    fsp.utimes(dataPath, now, now).catch(() => {});

    let mimeType = 'audio/mpeg';
    if (rawMeta) {
      try {
        const parsedMeta = JSON.parse(rawMeta);
        if (typeof parsedMeta.mimeType === 'string' && parsedMeta.mimeType.trim()) {
          mimeType = parsedMeta.mimeType;
        }
      } catch {
        // Ignore malformed metadata and keep the default content type.
      }
    }

    return {
      found: true,
      data: dataBuffer,
      mimeType,
    };
  } catch {
    return {
      found: false,
      data: null,
      mimeType: null,
    };
  }
}

/**
 * Lists original cached files for shared pruning and storage statistics.
 */
async function listAudioCacheEntries() {
  const audioDirectory = getAudioCacheDirectory();
  try {
    const names = (await fsp.readdir(audioDirectory)).filter((name) => name.endsWith('.bin'));
    return Promise.all(names.map(async (name) => {
      const stat = await fsp.stat(path.join(audioDirectory, name));
      return { name, size: stat.size, usedAt: stat.mtimeMs };
    }));
  } catch {
    return [];
  }
}

async function removeAudioCacheEntry(name) {
  if (!/^[a-zA-Z0-9_-]+\.bin$/.test(String(name || ''))) return;
  const base = path.join(getAudioCacheDirectory(), name.replace(/\.bin$/, ''));
  await Promise.allSettled([
    fsp.rm(`${base}.bin`, { force: true }),
    fsp.rm(`${base}.json`, { force: true }),
  ]);
}

/** Every file the media-cache budget counts: original audio, transcodes, and Spotify's encrypted files. */
async function listMediaCacheEntries() {
  const [audioEntries, transcodeEntries, spotifyEntries] = await Promise.all([
    listAudioCacheEntries(),
    transcodeService.listCacheEntries(),
    spotifyApiBridge.audioFiles.list(),
  ]);
  return [
    ...audioEntries.map(entry => ({ ...entry, name: `audio:${entry.name}` })),
    ...transcodeEntries.map(entry => ({ ...entry, name: `transcode:${entry.name}` })),
    ...spotifyEntries.map(entry => ({ ...entry, name: `spotify:${entry.name}` })),
  ];
}

/** Prunes original, transcoded and Spotify audio as one media-cache budget. */
async function pruneMediaCache(limitBytes, protectedTranscodeEntry = null) {
  const resolvedLimit = resolveCacheLimit(limitBytes);
  if (resolvedLimit === Infinity) return;

  try {
    let entries = await listMediaCacheEntries();
    // Entries the renderer is streaming are unevictable but still spend the budget: a fully
    // buffered media element stops touching its file, so LRU alone would drop it mid-playback.
    const protectedNames = new Set(transcodeService.getPinnedCacheKeys().map(key => `transcode:${key}`));
    if (protectedTranscodeEntry) protectedNames.add(`transcode:${protectedTranscodeEntry.cacheKey}`);
    const protectedEntries = entries.filter(entry => protectedNames.has(entry.name));
    let protectedBytes = protectedEntries.reduce((total, entry) => total + entry.size, 0);
    if (protectedTranscodeEntry && !protectedEntries.some(entry => entry.name === `transcode:${protectedTranscodeEntry.cacheKey}`)) {
      protectedBytes += protectedTranscodeEntry.size;
    }
    entries = entries.filter(entry => !protectedNames.has(entry.name));
    const effectiveLimit = protectedBytes > 0 ? Math.max(1, resolvedLimit - protectedBytes) : resolvedLimit;

    for (const name of selectEvictions(entries, effectiveLimit)) {
      if (name.startsWith('audio:')) await removeAudioCacheEntry(name.slice('audio:'.length));
      else if (name.startsWith('transcode:')) await transcodeService.removeCacheEntry(name.slice('transcode:'.length));
      else if (name.startsWith('spotify:')) await spotifyApiBridge.audioFiles.remove(name.slice('spotify:'.length));
    }
  } catch (error) {
    console.warn('[AudioCache] Failed to prune media cache directories', error);
  }
}

async function writeAudioCacheEntry(cacheKey, data, mimeType, limitBytes) {
  const { dataPath, metaPath } = getAudioCachePaths(cacheKey);
  await ensureAudioCacheDirectory();

  const buffer = Buffer.isBuffer(data)
    ? data
    : Buffer.from(data instanceof ArrayBuffer ? new Uint8Array(data) : data);

  await Promise.all([
    fsp.writeFile(dataPath, buffer),
    fsp.writeFile(metaPath, JSON.stringify({
      cacheKey,
      mimeType: mimeType || 'audio/mpeg',
      size: buffer.byteLength,
      updatedAt: Date.now(),
    }), 'utf-8'),
  ]);

  await pruneMediaCache(limitBytes);
}

async function getAudioCacheUsageBytes() {
  try {
    return (await listMediaCacheEntries()).reduce((total, entry) => total + entry.size, 0);
  } catch {
    return 0;
  }
}

async function getAudioCacheStats() {
  try {
    const entries = await listMediaCacheEntries();

    return {
      size: entries.reduce((total, entry) => total + entry.size, 0),
      count: entries.length,
    };
  } catch {
    return {
      size: 0,
      count: 0,
    };
  }
}

async function clearAudioCacheDirectory() {
  try {
    await Promise.all([
      fsp.rm(getAudioCacheDirectory(), { recursive: true, force: true }),
      transcodeService.clearCache(),
      spotifyApiBridge.audioFiles.clear(),
    ]);
  } catch (error) {
    console.warn('[AudioCache] Failed to clear cache directory', error);
  }
}

async function ensureCoverCacheDirectory() {
  await fsp.mkdir(getCoverCacheDirectory(), { recursive: true });
}

async function readCoverCacheEntry(cacheKey) {
  const { dataPath, metaPath } = getCoverCachePaths(cacheKey);
  try {
    const [dataBuffer, rawMeta] = await Promise.all([
      fsp.readFile(dataPath),
      fsp.readFile(metaPath, 'utf-8').catch(() => null),
    ]);
    if (dataBuffer.byteLength === 0) {
      await Promise.allSettled([fsp.rm(dataPath, { force: true }), fsp.rm(metaPath, { force: true })]);
      return { found: false, data: null, mimeType: null };
    }
    try {
      const parsedMeta = rawMeta ? JSON.parse(rawMeta) : null;
      const validMeta = parsedMeta
        && parsedMeta.cacheKey === cacheKey
        && typeof parsedMeta.mimeType === 'string'
        && parsedMeta.mimeType.startsWith('image/')
        && parsedMeta.size === dataBuffer.byteLength;
      if (!validMeta) throw new Error('Invalid cover cache metadata');
      return { found: true, data: dataBuffer, mimeType: parsedMeta.mimeType };
    } catch {
      await Promise.allSettled([fsp.rm(dataPath, { force: true }), fsp.rm(metaPath, { force: true })]);
      return { found: false, data: null, mimeType: null };
    }
  } catch {
    return { found: false, data: null, mimeType: null };
  }
}

async function writeCoverCacheEntry(cacheKey, data, mimeType) {
  const { dataPath, metaPath } = getCoverCachePaths(cacheKey);
  await ensureCoverCacheDirectory();
  const buffer = Buffer.isBuffer(data)
    ? data
    : Buffer.from(data instanceof ArrayBuffer ? new Uint8Array(data) : data);
  if (buffer.byteLength === 0) throw new Error('Cannot persist an empty cover payload');
  if (typeof mimeType !== 'string' || !mimeType.startsWith('image/')) {
    throw new Error('Cover cache only accepts image payloads');
  }
  await Promise.all([
    fsp.writeFile(dataPath, buffer),
    fsp.writeFile(metaPath, JSON.stringify({
      cacheKey,
      mimeType: mimeType || 'application/octet-stream',
      size: buffer.byteLength,
      updatedAt: Date.now(),
    }), 'utf-8'),
  ]);
}

async function removeCoverCacheEntry(cacheKey) {
  const { dataPath, metaPath } = getCoverCachePaths(cacheKey);
  await Promise.allSettled([fsp.rm(dataPath, { force: true }), fsp.rm(metaPath, { force: true })]);
}

async function getCoverCacheUsageBytes() {
  try {
    const entries = await fsp.readdir(getCoverCacheDirectory(), { withFileTypes: true });
    let total = 0;
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.bin')) continue;
      total += (await fsp.stat(path.join(getCoverCacheDirectory(), entry.name))).size;
    }
    return total;
  } catch {
    return 0;
  }
}

async function clearCoverCacheDirectory() {
  try {
    await fsp.rm(getCoverCacheDirectory(), { recursive: true, force: true });
  } catch (error) {
    console.warn('[CoverCache] Failed to clear cache directory', error);
  }
}

const { createNetworkRecorder } = require('./networkRecorder.cjs');
const { createNeteaseBackend } = require('./netease/neteaseBackend.cjs');
const { createQqBackend } = require('./qq/qqBackend.cjs');
const { registerLoginBackendIpc } = require('./loginBackendIpc.cjs');

// 主线程里内嵌后端的出站连接记录：要在它们发出请求之前开始订阅。工作线程里发出的请求另有一份记录（见 networkRecorder.cjs）。
const networkRecorder = createNetworkRecorder();
networkRecorder.start();

function broadcastToWindows(channel, payload) {
  BrowserWindow.getAllWindows().forEach((win) => {
    if (!win.isDestroyed()) {
      win.webContents.send(channel, payload);
    }
  });
}

// 网易云本地 API 的包不在主线程里加载，在工作线程里加载和运行（原因见 neteaseApiWorker.cjs）。
// 拉起本身（网络请求）在 app ready 之后由 start() 进行。
const neteaseBackend = createNeteaseBackend({
  broadcast: broadcastToWindows,
  // 和主线程里没人接的 rejection 同一个去处：写一份报告，不打断用户。
  onUnhandledRejection: (reason) => {
    crashLog.reportError('unhandledRejection', reason, { announceToUser: false });
  },
});
mainProcessStartupPromise.then((startupResult) => {
  if (startupResult !== 'duplicate' && startupResult !== 'spawned') {
    neteaseBackend.preload();
  }
}, () => {
  // 启动准备本身失败时，ready 的处理函数里等的是同一个 promise，由那里报出来；这里不再报一遍。
});

// Runs @yakult-green-tea/qq-music-api in-process. Device identifiers remain in their existing file;
// account credentials are owned by the API and cross this boundary only through an encrypted
// main-process repository. The renderer continues to receive only an opaque session token.
const qqBackend = createQqBackend({
  broadcast: broadcastToWindows,
  networkRecorder,
  getStateFilePath: () => path.join(app.getPath('userData'), 'qq-auth-state', 'qq-device.json'),
  authSessionRepository: qqAuthSessionRepository,
});

function isElectronDevRuntime() {
  return process.env.ELECTRON_DEV === 'true' || process.env.NODE_ENV === 'development';
}

function loadAppEntry(win, query = {}) {
  if (isElectronDevRuntime()) {
    const url = new URL('http://localhost:3000');
    Object.entries(query).forEach(([key, value]) => {
      url.searchParams.set(key, String(value));
    });
    win.loadURL(url.toString());
    return;
  }

  win.loadFile(path.join(__dirname, '../dist/index.html'), { query });
}





function createWindow(options = {}) {
  const { showImmediately = true } = options;
  const { bounds: storedBounds, isMaximized } = getStoredWindowState();
  const windowBounds = ensureWindowBoundsVisible(storedBounds);


  let win;
  try {
    win = new BrowserWindow({
      ...windowBounds,

      minWidth: 350,
      minHeight: 100,
      frame: false,



      backgroundColor: '#09090b',


      autoHideMenuBar: true,
      icon: APP_ICON_PATH,

      show: showImmediately,
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        nodeIntegration: false,
        contextIsolation: true,
        webSecurity: true, // Disable for local app
        backgroundThrottling: false
      }
    });
  } catch (error) {
    console.error('[Window] Failed to create main window', error);

    throw error;
  }





  // A window that stops answering: with mods running, offer to wait or to reopen without them.
  win.on('unresponsive', () => {
    win.__stoppedAnswering = true;
    void offerReopenWithoutMods(win);
  });
  win.on('responsive', () => {
    // It answers again: the question is no longer true, so it is taken down.
    noteWindowNotStuck(win);
  });
  // Windows ends the session (shutdown, restart, log-off) without `before-quit`: for the start
  // note this is that normal way out (see `before-quit`).
  win.on('session-end', () => {
    modSystem?.noteNormalQuit();
  });
  // The page itself did not load (-3 is a load given up for another, such as a reload): for the
  // start note that start went wrong, like a page whose process ended (below).
  win.webContents.on('did-fail-load', (_event, errorCode, _errorDescription, _url, isMainFrame) => {
    if (isMainFrame && errorCode !== -3 && win === mainWindow) {
      modSystem?.notePageFailed();
    }
  });

  win.webContents.on('render-process-gone', (_event, details) => {
    // Whatever ended it, the page that may have been stuck is gone.
    noteWindowNotStuck(win);
    if (win.__reopeningWithoutMods) {
      // Ended on purpose by offerReopenWithoutMods, which loads the page again itself.
      win.__reopeningWithoutMods = false;
      return;
    }
    if (win === mainWindow) {
      // For the mods' start note: a start during which the page's process ended went wrong,
      // also when the app is then left the normal way (safeStart.cjs).
      modSystem?.notePageFailed();
    }

    if (win === mainWindow && shouldReloadMainRenderer(win, details)) {
      win.__rendererCrashReloads.push(Date.now());
      win.webContents.reload();
      return;
    }

    // The main page is gone and nothing loads it again (killed, out of memory, crashed past the
    // reload limit): mpv must not play on behind a dead window. A reloaded page (above) adopts it.
    if (win === mainWindow) {
      void hifiSession.stop();
    }
  });

  loadAppEntry(win);
  if (isElectronDevRuntime()) {
    win.webContents.openDevTools();
  }

  if (isMaximized) {
    win.maximize();
  }

  mainWindow = win;

  win.on('resize', () => {
    saveWindowState(win, { deferred: true });
  });
  win.on('move', () => {
    saveWindowState(win, { deferred: true });
  });
  // macOS completes fullscreen asynchronously; notify after the native transition, including
  // transitions initiated by the system menu or keyboard instead of the titlebar button.
  win.on('enter-full-screen', () => {

    win.webContents.send('window-fullscreen-changed', true);
  });
  win.on('leave-full-screen', () => {

    win.webContents.send('window-fullscreen-changed', false);
  });
  win.on('maximize', () => {
    saveWindowState(win);
  });
  win.on('unmaximize', () => {
    saveWindowState(win);
  });
  win.on('close', () => {
    saveWindowState(win);
  });
  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
      // macOS keeps the app running when its window is closed, so no `before-quit` follows: for
      // the mods' start note, closing the window is the normal way out there (see `before-quit`).
      // Not for a page that had stopped answering: that is what the note is for.
      if (process.platform === 'darwin' && !win.__stoppedAnswering) {
        modSystem?.noteNormalQuit();
      }

      // HiFi: mpv plays on in its own process, with no page left to pause it, move to the next
      // song or let the device go (macOS keeps the app running here). A window rebuild hands mpv
      // over to the new page and has replaced mainWindow before the old one closes, so this only
      // runs when the page that drove it is gone for good: stop it, as the Web engine stops with
      // its page.
      void hifiSession.stop();


      // The hidden YouTube Music sandbox window would otherwise keep the app from quitting.
      ytmSandbox.destroy();

    }
  });

  return win;
}






app.whenReady().then(async () => {
  applyTileMemoryBudget(app, screen);
  const startupResult = await mainProcessStartupPromise;
  if (startupResult === 'duplicate') {
    app.quit();
    return;
  }
  // Partial mpv downloads and half-extracted runtimes that an exit cut off (app.exit, a crash, a
  // forced kill) go once per launch, also for someone who never downloads again. Only the instance
  // holding the single-instance lock sweeps them: a second launch on its way out would delete the
  // download the first one is still writing into the shared userData folder.
  hifiInstaller.pruneLeftovers()
    .catch(error => console.warn('[HiFi] could not remove leftover mpv downloads', error));

  if (process.platform === 'win32') {
    app.setAppUserModelId(WINDOWS_APP_USER_MODEL_ID);
  }

  if (process.platform === 'linux' && typeof safeStorage.getSelectedStorageBackend === 'function') {
    const backend = safeStorage.getSelectedStorageBackend();
    // Without a real backend the KuGou and QQ repositories keep credentials in memory only, so this
    // line is the fastest way to tell a lost-login report apart from an authentication bug.
    if (backend === 'basic_text' || !safeStorage.isEncryptionAvailable()) {
      console.warn('[Electron] No OS credential encryption available; online accounts will not persist', {
        backend,
        desktop: process.env.XDG_CURRENT_DESKTOP || null,
      });
    }
  }

  // Seal AI API keys that older versions left in config.json as plaintext.
  try {
    aiCredentials.migrate();
  } catch (error) {
    console.warn('[AiCredentials] Migrating plaintext API keys failed', error);
  }

  setupFileSystemAccessPermissionHandlers();

  setupCorsBypassHandlers();
  localCoverAssetStore.registerProtocolHandler(protocol, electronNet);
  protocol.handle(YTM_AUDIO_SCHEME, request => ytmApiBridge.handleAudioRequest(request));
  protocol.handle(SPOTIFY_AUDIO_SCHEME, request => spotifyApiBridge.handleAudioRequest(request));
  // Transcode fallback is an optional degradation path; a failure preparing it must never keep
  // the rest of this handler, createWindow() included, from running.
  try {
    await transcodeService.initialize();
  } catch (error) {
    console.warn('[TranscodeFallback] Initialization failed; playback fallback is unavailable', error);
  }

  session.defaultSession.on('file-system-access-restricted', (event, details, callback) => {
    if (details.isDirectory) {
      const locale = getMainLocale();
      dialog.showMessageBox(mainWindow, {
        type: 'warning',
        title: locale.dialogImportTitle,
        message: locale.dialogImportMessage,
        buttons: [locale.dialogChooseOther, locale.dialogCancel],
        defaultId: 0,
        cancelId: 1,
      }).then(({ response }) => {
        if (response === 0) {
          callback('tryAgain');
        } else {
          callback('deny');
        }
      });
      return;
    }
    callback('deny');
  });

  // Not awaited: this performs network round trips (xeapi key, anonymous token) that used to keep
  // the window from appearing at all on a slow or blocked route. Status reaches the renderer over
  // netease-api-status-changed, and get-netease-port reports null until the server is listening.
  void neteaseBackend.start();
  await qqBackend.start();


  createWindow();
  focusMainWindow();

  try {
    modSystem = createModSystem({
      app,
      BrowserWindow,
      getMainWindow: () => mainWindow,
      getLocaleKey: getMainLocaleKey,
      isFeatureEnabled: () => readStoredBoolean(MOD_SYSTEM_ENABLED_SETTING_KEY, false),
    });
    modSystem.registerIpc();
    // Loads the enabled mods. If the last start never got to its end, it asks first whether to
    // start without mods this time, and loads once the answer is in (modSystem.cjs `start`).
    modSystem.start();
    if (readStoredBoolean(MOD_SYSTEM_ENABLED_SETTING_KEY, false)) {
      void modSystem.probeFfmpeg();
    }
  } catch (error) {
    console.error('[Mods] Failed to initialize the mod system', error);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();

    } else {
      focusMainWindow();
    }
  });
});

app.on('window-all-closed', () => {


  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// The bridges whose work under way holds a quit, each through its shutdown() (see before-quit).
const quitHoldingBridges = [ytmApiBridge, spotifyApiBridge];
// Set while a quit is held for such work (see before-quit).
let isQuitHeldForAccounts = false;

app.on('before-quit', (event) => {
  // Work of a bridge that must not be cut off: a web sign-in under way, whose ended browser leaves
  // a folder holding a whole sign-in session to remove; a token renewal whose answer is not stored
  // yet, as the next run may not be able to use the token it replaces. shutdown() answers a promise
  // while there is such work, settled in 3 seconds at most. The quit is held until all have
  // settled, and then asked for again; nothing below has run by then. A quit with no such work is
  // not held, and neither is one that arrives while another is held.
  const held = quitHoldingBridges.map(bridge => bridge.shutdown()).filter(Boolean);
  if (held.length > 0 && !isQuitHeldForAccounts) {
    isQuitHeldForAccounts = true;
    event.preventDefault();
    void Promise.all(held).then(() => app.quit());
    return;
  }
  isQuitHeldForAccounts = false;
  transcodeService.dispose();
  hifiSession.killSync();
  // An mpv download the quit cuts off is stopped: its partial files go now if there is time, or
  // with the installer's sweep of leftovers next time.
  hifiInstaller.cancel();


  // A question about a window that stopped answering is taken down: the app is leaving.
  mainWindow?.__unresponsivePrompt?.abort();
  if (modSystem) {
    try {
      modSystem.noteNormalQuit();
    } catch (error) {
      console.error('[Mods] Failed to take up the start note', error);
    }
    try {
      modSystem.dispose();
    } catch (error) {
      console.error('[Mods] Failed to dispose the mod system', error);
    }
  }

  void qqBackend.stop();

});

// Settings Management IPC
ipcMain.handle('window-set-native-theme', (event, themeSource) => {
  nativeTheme.themeSource = themeSource;
});

// Cache the main window's device pixel ratio so export window sizing can be
// expressed in physical pixels (see resize-main-window / video-export-prepare-window).


ipcMain.handle('get-settings', () => {
  return getPublicSettings();
});

ipcMain.handle('set-app-locale', (event, localeKey) => {
  if (localeKey === 'zh-CN' || localeKey === 'zh-TW' || localeKey === 'en' || localeKey === 'in' || localeKey === 'vi') {
    store.set(APP_LOCALE_KEY, localeKey);

  }
  return localeKey;
});

ipcMain.handle('save-settings', (event, key, value) => {
  // electron-store's set() also accepts an object of key/value pairs, which would bypass the
  // per-key guards below.
  if (typeof key !== 'string') {
    return getPublicSettings();
  }
  // The HiFi key is the old home of the approved mpv path (now in a file of main's own): nothing
  // reads it any more, and the renderer has no business writing it.
  if (isReservedAiCredentialKey(key) || isReservedHifiSettingKey(key)) {
    return getPublicSettings();
  }
  if (isAiCredentialKey(key)) {
    // Only a string is a key; '' is the explicit clear. Anything else must not wipe a saved key.
    if (typeof value === 'string') {
      aiCredentials.set(key, value);
    }
    return getPublicSettings();
  }

  let nextValue = value;


  store.set(key, nextValue);

  if (key === MOD_SYSTEM_ENABLED_SETTING_KEY && modSystem) {
    // Turning the switch off deactivates every running mod immediately rather
    // than only hiding the UI; turning it on discovers and activates whatever
    // the user had already confirmed.
    try {
      modSystem.loadAll();
    } catch (error) {
      console.error('[Mods] Failed to apply the mod system switch', error);
    }
  }




  return getPublicSettings();
});

ipcMain.handle('get-cache-directory', () => {
  return {
    path: getConfiguredCacheDirectory(),
    isDefault: !store.has(CACHE_DIRECTORY_SETTING_KEY),
  };
});

ipcMain.handle('choose-cache-directory', async () => {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return {
      canceled: true,
      path: getConfiguredCacheDirectory(),
      isDefault: !store.has(CACHE_DIRECTORY_SETTING_KEY),
    };
  }

  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Choose cache directory',
    properties: ['openDirectory', 'createDirectory'],
    defaultPath: getConfiguredCacheDirectory(),
  });

  if (result.canceled || result.filePaths.length === 0) {
    return {
      canceled: true,
      path: getConfiguredCacheDirectory(),
      isDefault: !store.has(CACHE_DIRECTORY_SETTING_KEY),
    };
  }

  const selectedPath = result.filePaths[0];
  store.set(CACHE_DIRECTORY_SETTING_KEY, selectedPath);

  return {
    canceled: false,
    path: selectedPath,
    isDefault: false,
  };
});

ipcMain.handle('reset-cache-directory', () => {
  store.delete(CACHE_DIRECTORY_SETTING_KEY);
  return {
    path: getConfiguredCacheDirectory(),
    isDefault: true,
  };
});

// What earlier versions downloaded, gone from this machine: up to 330MB nothing reads now. Once per
// launch, off the startup path; a file that will not go (in use, read-only) is tried again next time.
app.whenReady().then(() => setTimeout(() => {
  removeDownloadedLeftovers(getDownloadedModelsDirectory())
    .then(({ removed, bytes }) => {
      if (removed.length) console.log(`[Models] removed ${removed.length} downloaded model files (${Math.round(bytes / 1048576)}MB) the app no longer reads`);
    })
    .catch((error) => console.warn('[Models] could not remove the old downloads', error?.message || error));
}, 10_000));

// The same leftovers in the folder the listener chose for them (LEGACY_MODELS_DIRECTORY_SETTING_KEY)
// are theirs, not the app's: deleted only when they say so, from the one-time prompt in the renderer
// (components/modal/LegacyModelsPrompt.tsx). Only the old files go, never the folder or anything else
// in it (removeDownloadedLeftovers). Answered or dismissed, the setting is cleared and never asked again.
const getLegacyModelsDirectory = () => {
  const configured = store.get(LEGACY_MODELS_DIRECTORY_SETTING_KEY);
  if (typeof configured !== 'string' || !configured.trim()) return null;
  const dir = path.resolve(configured.trim());
  // userData/models is cleaned above without asking; the installer's own is never a leftover.
  const ours = [getDownloadedModelsDirectory(), getBundledModelsDirectory()].map(own => path.resolve(own));
  return ours.includes(dir) ? null : dir;
};

ipcMain.handle('legacy-models-check', async () => {
  const dir = getLegacyModelsDirectory();
  if (!dir) {
    store.delete(LEGACY_MODELS_DIRECTORY_SETTING_KEY);
    return null;
  }
  const { paths, bytes } = await measureLeftovers(dir);
  if (!paths.length) {
    // Moved, emptied by hand, or on a drive that is not connected: nothing to ask about. A drive that
    // comes back later is not asked about either - the folder is the listener's to tidy from here.
    store.delete(LEGACY_MODELS_DIRECTORY_SETTING_KEY);
    return null;
  }
  return { dir, count: paths.length, bytes };
});

ipcMain.handle('legacy-models-resolve', async (_event, action) => {
  const dir = getLegacyModelsDirectory();
  if (action === 'delete' && dir) {
    try {
      const { removed, bytes } = await removeDownloadedLeftovers(dir);
      console.log(`[Models] removed ${removed.length} old model files (${Math.round(bytes / 1048576)}MB) from ${dir}, as asked`);
    } catch (error) {
      // Kept, so the prompt comes back next launch rather than leaving files it said it would delete.
      console.warn('[Models] could not remove the old models in the chosen folder', error?.message || error);
      return { ok: false };
    }
  }
  store.delete(LEGACY_MODELS_DIRECTORY_SETTING_KEY);
  return { ok: true };
});

ipcMain.handle('legacy-models-open', async () => {
  const dir = getLegacyModelsDirectory();
  return dir ? (await shell.openPath(dir)) === '' : false;
});

ipcMain.handle('open-external-url', (event, url) => {
  return openExternalUrl(url);
});

ipcMain.handle('get-audio-cache', async (event, cacheKey) => {
  return readAudioCacheEntry(cacheKey);
});

ipcMain.handle('has-audio-cache', async (event, cacheKey) => {
  return hasAudioCacheEntry(cacheKey);
});

ipcMain.handle('save-audio-cache', async (event, cacheKey, data, mimeType, limitBytes) => {
  await writeAudioCacheEntry(cacheKey, data, mimeType, limitBytes);
  return true;
});

// A copy playback found to be less than the song: deleted only while it is the file that was read.
ipcMain.handle('remove-audio-cache', async (event, cacheKey, size) => {
  const { dataPath, metaPath } = getAudioCachePaths(cacheKey);
  return removeAudioCacheFileOfSize(dataPath, metaPath, size);
});

ipcMain.handle('get-audio-cache-usage', async () => {
  return getAudioCacheUsageBytes();
});

ipcMain.handle('get-audio-cache-stats', async () => {
  return getAudioCacheStats();
});

ipcMain.handle('clear-audio-cache', async () => {
  await clearAudioCacheDirectory();
  return true;
});

ipcMain.handle('transcode-fallback-request', async (_event, request) => {
  return transcodeService.request(request);
});

ipcMain.handle('transcode-fallback-cancel', (_event, requestId) => {
  return transcodeService.cancel(requestId);
});

ipcMain.handle('get-cover-cache', async (event, cacheKey) => {
  return readCoverCacheEntry(cacheKey);
});

ipcMain.handle('save-cover-cache', async (event, cacheKey, data, mimeType) => {
  await writeCoverCacheEntry(cacheKey, data, mimeType);
  return true;
});

ipcMain.handle('remove-cover-cache', async (event, cacheKey) => {
  await removeCoverCacheEntry(cacheKey);
  return true;
});

ipcMain.handle('get-cover-cache-usage', async () => {
  return getCoverCacheUsageBytes();
});

ipcMain.handle('clear-cover-cache', async () => {
  await clearCoverCacheDirectory();
  return true;
});

ipcMain.handle('has-local-cover-asset', async (_event, assetId) => {
  return localCoverAssetStore.has(assetId);
});

ipcMain.handle('save-local-cover-asset', async (_event, assetId, data, mimeType) => {
  await localCoverAssetStore.write(assetId, data, mimeType);
  return true;
});

ipcMain.handle('remove-local-cover-asset', async (_event, assetId) => {
  return localCoverAssetStore.remove(assetId);
});

ipcMain.handle('clear-local-cover-assets', async () => {
  return localCoverAssetStore.clear();
});

// 内嵌后端的端口、状态、重启、诊断快照与主动自检（electron/loginBackendIpc.cjs）。
registerLoginBackendIpc({
  ipcMain,
  app,
  safeStorage,
  getDefaultSession: () => session.defaultSession,
  neteaseBackend,
  qqBackend,
});

// Both channels reach the embedded KuGou API. `kugou-api-request` forwards the renderer's operation
// and params verbatim, so it is a write-capable surface rather than a read-only one; the bridge keeps
// its own operation allowlist, so what this guard adds is the caller surface. Trusted here means the
// two first-party windows - the main window and the remote-control window, which runs the same app
// and therefore the same online providers. `bodian-api-request` below gates the same way.
//
// Boundary, stated plainly: comparing webContents identity rejects other windows (a popup opened with
// window.open carries the same preload). It cannot stop script already running inside a trusted
// window - that is the CSP and preload layer's job, not this check's.
const isFirstPartyWindowContents = (event) => (
  isTrustedMainWindowContents(event.sender)
);

ipcMain.handle('kugou-api-status', createSenderGuardedHandler({
  channel: 'kugou-api-status',
  // 只回传可用性、登录状态与错误：拒绝时给一个「没有这个能力」的取值，让调用方走 unavailable 分支。
  isTrusted: isFirstPartyWindowContents,
  onUntrusted: () => null,
  handler: () => kugouApiBridge.getStatus(),
}));
ipcMain.handle('kugou-api-request', createSenderGuardedHandler({
  channel: 'kugou-api-request',
  isTrusted: isFirstPartyWindowContents,
  handler: (_event, operation, params) => kugouApiBridge.request(operation, params),
}));
ipcMain.handle('qishui-api-request', (event, operation, params) => {
  if (!isTrustedMainWindowContents(event.sender)) return { ok: false, error: { code: 'unavailable', message: 'Untrusted Qishui request' } };
  return qishuiApiBridge.request(operation, params);
});
ipcMain.handle('bodian-api-request', (event, operation, params) => {
  if (!isTrustedMainWindowContents(event.sender)) {
    return { ok: false, error: { code: 'unavailable', message: 'Untrusted Bodian request' } };
  }
  return bodianApiBridge.request(operation, params);
});
ipcMain.handle('ytm-api-request', (event, operation, params) => {
  if (!isTrustedMainWindowContents(event.sender)) {
    return { ok: false, error: { code: 'unavailable', message: 'Untrusted YouTube Music request' } };
  }
  return ytmApiBridge.request(operation, params);
});
ipcMain.handle('spotify-api-request', (event, operation, params) => {
  if (!isTrustedMainWindowContents(event.sender)) {
    return { ok: false, error: { code: 'unavailable', message: 'Untrusted Spotify request' } };
  }
  return spotifyApiBridge.request(operation, params);
});

ipcMain.handle('window-minimize', () => {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return false;
  }

  mainWindow.minimize();

  return true;
});

ipcMain.handle('window-toggle-maximize', () => {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return false;
  }

  if (mainWindow.isMaximized()) {
    mainWindow.unmaximize();
    return false;
  }

  mainWindow.maximize();
  return true;
});

ipcMain.handle('window-toggle-fullscreen', (event) => {
  if (!isTrustedMainWindowContents(event.sender) || !mainWindow || mainWindow.isDestroyed()) {
    return false;
  }

  const nextFullscreen = !isMainWindowFullscreen(mainWindow);
  setMainWindowFullscreen(mainWindow, nextFullscreen);
  return nextFullscreen;
});

ipcMain.handle('window-close', () => {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return false;
  }

  mainWindow.close();
  return true;
});

ipcMain.handle('app-quit', (event) => {
  if (!isTrustedMainWindowContents(event.sender)) {
    return false;
  }
  app.quit();
  return true;
});

ipcMain.handle('window-is-maximized', () => {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return false;
  }

  return mainWindow.isMaximized();
});

ipcMain.handle('window-is-fullscreen', (event) => {
  if (!isTrustedMainWindowContents(event.sender) || !mainWindow || mainWindow.isDestroyed()) {
    return false;
  }
  return isMainWindowFullscreen(mainWindow);
});






app.on('will-quit', () => {

  hifiSession.killSync();
  hifiMpris?.dispose();
  hifiInstaller.cancel();
});


// The export file is written chunk by chunk while recording (see videoExportFileWriter.cjs);
// a whole-file write would need the entire video in memory and in a single IPC message.


ipcMain.handle('debug-get-rendered-fonts', async (event, selector) => {
  if (!isTrustedMainWindowContents(event.sender)) {
    throw new Error('Untrusted renderer attempted to read rendered font data.');
  }

  return getRenderedFontReport(selector);
});

ipcMain.handle('lyric-proxy-fetch', async (event, url, init) => {
  if (!isTrustedMainWindowContents(event.sender)) {
    throw new Error('Untrusted renderer attempted to fetch lyric proxy data.');
  }

  if (typeof url !== 'string' || !url) {
    throw new Error('Missing lyric proxy url.');
  }

  return proxyLyricRequest(url, init);
});

// Integrate AI logic locally into Electron
ipcMain.handle('generate-theme', async (event, lyricsText, options = {}) => {
  try {
    const { isPureMusic = false, songTitle } = options;
    const provider = store.get('AI_PROVIDER') || 'gemini';
    const useSystemProxy = store.get('USE_SYSTEM_PROXY_FOR_AI') || false;
    const customFetch = (url, options) => fetchWithOptionalSystemProxy(url, options, useSystemProxy);
    const snippet = lyricsText.slice(0, 2000);

    let dualTheme = null;

    if (provider === 'openai') {
      const systemPrompt = buildThemeSystemPrompt(true);
      const sourcePrompt = buildThemeSourcePrompt(snippet, isPureMusic, songTitle);
      const content = await runAiJsonCompletion({
        store: aiCredentials.settingsView,
        task: 'theme',
        systemPrompt,
        sourcePrompt,
        schema: THEME_JSON_SCHEMA,
        schemaName: THEME_JSON_SCHEMA_NAME,
        customFetch,
        answerTokens: THEME_MAX_OUTPUT_TOKENS,
      });

      let jsonStr = content.trim();
      if (jsonStr.startsWith('```')) {
        jsonStr = jsonStr.replace(/^```(json)?\n/, '').replace(/\n```$/, '');
      }
      dualTheme = sanitizeGeneratedDualTheme(JSON.parse(jsonStr));

      const providerLabel = await aiProviderLabel(aiCredentials.settingsView);
      dualTheme.light.provider = providerLabel;
      dualTheme.dark.provider = providerLabel;

    } else {
      const systemPrompt = buildThemeSystemPrompt(true);
      const sourcePrompt = buildThemeSourcePrompt(snippet, isPureMusic, songTitle);
      // The key is read through the credential store's view (decrypted in the main process only);
      // runGeminiThemeCompletion throws when it is not configured.
      dualTheme = sanitizeGeneratedDualTheme(await runGeminiThemeCompletion({
        store: aiCredentials.settingsView,
        systemPrompt,
        sourcePrompt,
        responseSchema: getGeminiResponseSchema(),
        answerTokens: THEME_MAX_OUTPUT_TOKENS,
        customFetch
      }));

      dualTheme.light.provider = 'Google Gemini (Local)';
      dualTheme.dark.provider = 'Google Gemini (Local)';
    }

    dualTheme.light.fontStyle = 'sans';
    dualTheme.light.animationIntensity = 'normal';
    dualTheme.dark.fontStyle = 'sans';
    dualTheme.dark.animationIntensity = 'normal';
    return dualTheme;
  } catch (e) {
    console.error(e);
    throw new Error(e instanceof Error ? e.message : String(e));
  }
});

registerAiModelDiscovery({ ipcMain, aiCredentials, store, isTrustedMainWindowContents, fetchWithOptionalSystemProxy });

// "Test connection" button in AI settings: sends "hello" using the values currently in the form
// (not the saved ones, nothing is persisted) over the same fetch/proxy path as real AI requests.
// Never throws: a failed connection is returned as a displayable result, and the key is not echoed.
ipcMain.handle('ai-test-connection', async (event, payload) => {
  if (!isTrustedMainWindowContents(event.sender)) {
    return { ok: false, durationMs: 0, errorKind: 'invalid', error: 'Untrusted caller.' };
  }
  try {
    const useSystemProxy = payload && typeof payload === 'object' && typeof payload.useSystemProxy === 'boolean'
      ? payload.useSystemProxy
      : (store.get('USE_SYSTEM_PROXY_FOR_AI') || false);
    const customFetch = (url, options) => fetchWithOptionalSystemProxy(url, options, useSystemProxy);
    // An empty key field means "use the saved key": the renderer never receives it to send back.
    let testPayload = payload;
    if (payload && typeof payload === 'object'
      && (payload.apiKey === undefined || payload.apiKey === null || typeof payload.apiKey === 'string')) {
      const resolved = aiCredentials.resolveTestApiKey(payload.provider, payload.apiKey, payload.apiUrl);
      if (resolved.error) {
        return { ok: false, durationMs: 0, errorKind: 'config', error: resolved.error };
      }
      testPayload = { ...payload, apiKey: resolved.apiKey };
    }
    return await runAiConnectionTest(testPayload, { customFetch });
  } catch (e) {
    console.error('[ai-test] failed:', e instanceof Error ? e.message : String(e));
    return { ok: false, durationMs: 0, errorKind: 'network', error: 'Connection test failed unexpectedly.' };
  }
});

// Word-segments the current song's lyric lines with whichever model the user configured. Shares
// its prompt with the web handlers and with the client's copy-to-a-model-site path through
// shared/lyricSegmentationPrompt.cjs, so all four routes ask for exactly the same thing.
ipcMain.handle('segment-lyrics', async (event, lines) => {
  // Held outside the try so the failure path can print what the model actually said. Without it a
  // rejected response gives the user a stack trace and nothing to act on.
  let rawResponse = null;
  try {
    const sourceLines = Array.isArray(lines) ? lines.map((line) => String(line == null ? '' : line)) : [];
    if (sourceLines.length === 0) {
      throw new Error('No lyric lines to segment');
    }

    const useSystemProxy = store.get('USE_SYSTEM_PROXY_FOR_AI') || false;
    const customFetch = (url, options) => fetchWithOptionalSystemProxy(url, options, useSystemProxy);
    console.log(`[segment-lyrics] segmenting ${sourceLines.length} lines`
      + ` via ${store.get('AI_PROVIDER') || 'gemini'}${useSystemProxy ? ' (system proxy)' : ''}`);

    rawResponse = await runAiJsonCompletion({
      store: aiCredentials.settingsView,
      // Splitting text at word boundaries has nothing to reason about, and a reasoning model left
      // to its own devices spends the whole budget thinking and returns nothing. The segmentation
      // task is what tells each provider's adapter to switch reasoning off (on Gemini, the zero
      // thinking budget of SEGMENTATION_GEMINI_GENERATION_CONFIG).
      task: 'segmentation',
      systemPrompt: buildSegmentationSystemPrompt(),
      sourcePrompt: buildSegmentationSourcePrompt(sourceLines),
      schema: SEGMENTATION_JSON_SCHEMA,
      schemaName: SEGMENTATION_SCHEMA_NAME,
      // Gemini takes its own dialect; see the generation config's comment for the measurements.
      // Sending neither the schema nor the zero thinking budget is what made this take 40s.
      geminiSchema: SEGMENTATION_GEMINI_SCHEMA,
      customFetch,
      answerTokens: SEGMENTATION_MAX_OUTPUT_TOKENS,
    });

    const { boundaries, rejections } = parseSegmentationResponse(rawResponse, sourceLines);
    if (rejections.length > 0) {
      // Not fatal: those lines keep the default split. Logged because a model that mangles many
      // lines is worth noticing, and the renderer only sees a count.
      console.warn(`[segment-lyrics] ${rejections.length}/${sourceLines.length} lines rejected;`
        + ` first: ${rejections[0]}`);
    }
    return boundaries;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error('[segment-lyrics] failed:', message);
    if (rawResponse) {
      console.error('[segment-lyrics] raw model response:', String(rawResponse).slice(0, 4000));
    }
    throw new Error(message);
  }
});
