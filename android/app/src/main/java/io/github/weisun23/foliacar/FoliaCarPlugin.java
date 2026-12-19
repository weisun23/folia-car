package io.github.weisun23.foliacar;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.util.DisplayMetrics;
import android.util.Log;
import android.util.Base64;
import android.webkit.WebView;
import androidx.activity.result.ActivityResult;
import androidx.core.content.pm.PackageInfoCompat;
import androidx.documentfile.provider.DocumentFile;
import androidx.media3.common.util.UnstableApi;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONObject;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.LinkedHashMap;
import java.nio.charset.StandardCharsets;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.ByteArrayOutputStream;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Folia Web 业务与独立播放服务、系统目录授权之间的窄桥接。 */
@UnstableApi
@CapacitorPlugin(name = "FoliaCar")
public class FoliaCarPlugin extends Plugin {
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ExecutorService directoryExecutor = Executors.newSingleThreadExecutor();
    /** 留在本进程，避免 Capacitor 把大歌单连同活动状态写入系统 Bundle。 */
    private volatile String pendingJsonDocument;
    private final ExecutorService musicHttpExecutor = Executors.newFixedThreadPool(3);
    /** AI生成可能持续数十秒，独立线程避免占满音乐请求。 */
    private final ExecutorService aiHttpExecutor = Executors.newSingleThreadExecutor();
    private final List<Runnable> waiting = new ArrayList<>();
    private FoliaPlaybackService playbackService;
    private boolean bound;
    private boolean destroyed;
    /** 首网页已读取启动意图后，图标重入才允许直接控制原生声音。 */
    private boolean launchBridgeReady;
    private PlatformMusicHost platformMusicHost;
    private EncryptedAiSettings encryptedAiSettings;
    /** 两个后端共用一个出口序号，防止切换后接受旧引擎的迟到事件。 */
    private static long bridgeStateSequence;
    private OfficialYoutubePlayback officialYoutubePlayback;
    private boolean youtubeSelected;
    private JSObject nextYoutube;
    private double requestedVolume = 1;
    private boolean requestedMuted;
    private final FoliaPlaybackService.Listener listener = new FoliaPlaybackService.Listener() {
        @Override public void onState(JSObject state) {
            if (youtubeSelected) {
                // 旧 MediaSession 的直接控制也不能恢复第二路声音；其事件不贴到视频后端。
                if (playbackService != null && (state.optBoolean("playing") || state.optBoolean("playWhenReady"))) {
                    playbackService.setVolume(0, true); playbackService.pause();
                }
                return;
            }
            if (nextYoutube != null && state.optBoolean("ended") && getActivity() != null && getActivity().hasWindowFocus()) {
                JSObject next = nextYoutube; nextYoutube = null;
                selectYoutube(playbackService, next);
                officialYoutubePlayback.play(getActivity());
                publishAction("nexttrack");
                return;
            }
            notifyListeners("playbackState", stampPlaybackState(state));
        }
        @Override public void onAction(String action) {
            if (youtubeSelected && officialYoutubePlayback != null) {
                try {
                    if ("play".equals(action)) officialYoutubePlayback.play(getActivity());
                    else if ("pause".equals(action)) officialYoutubePlayback.pause();
                } catch (Exception exception) { Log.w(FoliaPlaybackService.TAG, "官方视频需在应用前台继续播放"); }
            }
            publishAction(action);
        }
    };
    private final ServiceConnection connection = new ServiceConnection() {
        @Override public void onServiceConnected(ComponentName name, IBinder binder) {
            playbackService = ((FoliaPlaybackService.LocalBinder) binder).service();
            playbackService.addListener(listener);
            List<Runnable> pending = new ArrayList<>(waiting);
            waiting.clear();
            for (Runnable runnable : pending) runnable.run();
            Log.i(FoliaPlaybackService.TAG, "Web 页面已连接原生播放服务");
        }
        @Override public void onServiceDisconnected(ComponentName name) { playbackService = null; }
    };

    @Override public void load() {
        encryptedAiSettings = new EncryptedAiSettings(getContext());
        handler.post(() -> {
            Intent intent = new Intent(getContext(), FoliaPlaybackService.class).setAction(FoliaPlaybackService.BIND_ACTION);
            bound = getContext().bindService(intent, connection, Context.BIND_AUTO_CREATE);
            if (!bound) Log.e(FoliaPlaybackService.TAG, "无法绑定原生播放服务");
        });
    }

    /** 加载原生声音，时间以秒计；相同来源复用服务中的当前进度。 */
    @PluginMethod public void load(PluginCall call) {
        withService(call, service -> {
            String source = call.getString("source", "");
            if (source.startsWith("folia-youtube:")) { selectYoutube(service, call.getData()); return officialYoutubePlayback.state(); }
            boolean switchingFromYoutube = youtubeSelected;
            if (switchingFromYoutube) { officialYoutubePlayback.stop(); youtubeSelected = false; service.pause(); }
            nextYoutube = null; service.load(call.getData());
            if (switchingFromYoutube) service.setVolume(requestedVolume, requestedMuted);
            return service.state();
        });
    }
    /** 预备已由官方业务解析地址的下一首，不主动下载整个文件。 */
    @PluginMethod public void setNext(PluginCall call) {
        withService(call, service -> {
            String source = call.getString("source", "");
            if (source.startsWith("folia-youtube:") && OfficialYoutubePlayback.videoId(source) == null) throw new IllegalArgumentException("YouTube 控制标识无效");
            if (youtubeSelected) { officialYoutubePlayback.setNext(call.getData()); return officialYoutubePlayback.state(); }
            if (OfficialYoutubePlayback.videoId(source) != null) { nextYoutube = preparedYoutube(call.getData()); service.setNext(new JSObject()); }
            else { nextYoutube = null; service.setNext(call.getData()); }
            return service.state();
        });
    }
    /** 用户明确恢复播放。 */
    @PluginMethod public void play(PluginCall call) {
        withService(call, service -> {
            requireDeck(call, service);
            if (youtubeSelected) { officialYoutubePlayback.play(getActivity()); return officialYoutubePlayback.state(); }
            service.play(); return service.state();
        });
    }
    /** 显式暂停当前声音；旧节点清源携带的过期请求只能读取状态，不能暂停新曲。 */
    @PluginMethod public void pause(PluginCall call) {
        withService(call, service -> {
            String requestedId = call.getData().has("requestId") ? call.getData().optString("requestId", "") : null;
            // withService 在主线程执行，校验与暂停之间不会插入另一次 timeline 切换。
            String currentRequest = youtubeSelected ? officialYoutubePlayback.currentRequestId() : service.currentRequestId();
            if (PlaybackPolicy.shouldPauseRequest(requestedId, currentRequest)) {
                if (youtubeSelected) officialYoutubePlayback.pause(); else service.pause();
            }
            else Log.i(FoliaPlaybackService.TAG, "已忽略旧音频请求的清源暂停");
            return youtubeSelected ? officialYoutubePlayback.state() : service.state();
        });
    }
    /** 按秒跳转。 */
    @PluginMethod public void seek(PluginCall call) {
        withService(call, service -> {
            requireDeck(call, service);
            if (youtubeSelected) officialYoutubePlayback.seek(call.getData().optDouble("position", 0));
            else service.seek(call.getData().optDouble("position", 0));
            return youtubeSelected ? officialYoutubePlayback.state() : service.state();
        });
    }
    /** 调整应用音量，不修改车机系统音量。 */
    @PluginMethod public void setVolume(PluginCall call) {
        withService(call, service -> {
            requestedVolume = call.getData().optDouble("volume", 1); requestedMuted = call.getData().optBoolean("muted", false);
            if (youtubeSelected) officialYoutubePlayback.setVolume(requestedVolume, requestedMuted);
            else service.setVolume(requestedVolume, requestedMuted);
            return youtubeSelected ? officialYoutubePlayback.state() : service.state();
        });
    }
    /** 当前曲目循环开关，队列顺序仍由官方业务维护。 */
    @PluginMethod public void setLoop(PluginCall call) {
        withService(call, service -> {
            if (youtubeSelected) officialYoutubePlayback.setLoop(call.getData().optBoolean("loop", false));
            else service.setLoop(call.getData().optBoolean("loop", false));
            return youtubeSelected ? officialYoutubePlayback.state() : service.state();
        });
    }
    /** 页面重建时读取正在运行的声音状态。 */
    @PluginMethod public void getState(PluginCall call) { withService(call, service -> youtubeSelected ? officialYoutubePlayback.state() : service.state()); }
    /** 人工新启动只交给第一个网页，渲染器重建不能借此恢复已暂停的音乐。 */
    @PluginMethod public void consumeAppLaunch(PluginCall call) {
        handler.post(() -> {
            Activity activity = getActivity();
            launchBridgeReady = true;
            boolean explicitLaunch = activity instanceof MainActivity && ((MainActivity) activity).consumeAppLaunch();
            JSObject result = new JSObject();
            result.put("explicitLaunch", explicitLaunch);
            call.resolve(result);
            Log.i(FoliaPlaybackService.TAG, String.format(Locale.ROOT, "网页已消费本次人工启动意图 explicitLaunch=%s", explicitLaunch));
        });
    }
    /** Activity主线程同步处理图标重入，后来的暂停、焦点丢失和noisy仍能撤销播放。 */
    void resumeFromLauncher() {
        if (destroyed || !launchBridgeReady || playbackService == null || !(getActivity() instanceof MainActivity)) return;
        boolean autoResume = getContext().getSharedPreferences(FoliaPlaybackService.PREFS, Context.MODE_PRIVATE).getBoolean("autoResume", false);
        JSObject state = youtubeSelected ? officialYoutubePlayback.state() : playbackService.state();
        boolean hasSource = !state.optString("source", "").isEmpty();
        boolean requested = ((MainActivity) getActivity()).consumeAppLaunchPlayback(autoResume, hasSource);
        Log.i(FoliaPlaybackService.TAG, String.format(Locale.ROOT, "图标重入播放决策 enabled=%s hasSource=%s requested=%s youtube=%s", autoResume, hasSource, requested, youtubeSelected));
        if (!requested) return;
        try {
            if (youtubeSelected) officialYoutubePlayback.play(getActivity()); else playbackService.play();
        } catch (RuntimeException exception) {
            // 视频仍遵守已有前台焦点要求，不绕过限制，也不留下自动重试。
            Log.w(FoliaPlaybackService.TAG, "本次图标重入未能恢复播放，等待用户明确播放", exception);
        }
    }
    /** 更新 Android 通知和媒体会话中的歌曲信息。 */
    @PluginMethod public void setMetadata(PluginCall call) {
        withService(call, service -> {
            if (youtubeSelected) officialYoutubePlayback.setMetadata(call.getData()); else service.setMetadata(call.getData());
            return youtubeSelected ? officialYoutubePlayback.state() : service.state();
        });
    }
    /** 查看原生音频缓存占用。 */
    @PluginMethod public void getCacheInfo(PluginCall call) { withService(call, FoliaPlaybackService::cacheInfo); }
    /** 清理缓存时保护当前项和下一首。 */
    @PluginMethod public void clearCache(PluginCall call) { withService(call, FoliaPlaybackService::clearCache); }
    /** 仅返回可确认平台的 Media3 缓存用量。 */
    @PluginMethod public void getProviderCacheUsage(PluginCall call) { withService(call, FoliaPlaybackService::providerCacheUsage); }
    /** 按指定平台清理，不允许在平台为空时退回全量清理。 */
    @PluginMethod public void clearProviderCache(PluginCall call) {
        withService(call, service -> {
            JSONObject current = youtubeSelected ? officialYoutubePlayback.state().optJSONObject("context") : null;
            JSONObject prepared = youtubeSelected ? officialYoutubePlayback.preparedContext()
                    : nextYoutube == null ? null : nextYoutube.optJSONObject("context");
            return service.clearProviderCache(call.getString("providerId", ""), current, prepared);
        });
    }
    /** 只有网络音频完整缓存后才向业务层报告离线可读。 */
    @PluginMethod public void getCachedSource(PluginCall call) {
        withService(call, service -> service.getCachedSource(call.getString("cacheKey", "")));
    }
    /** 将 Web blob 按受限分块转入应用私有缓存。 */
    @PluginMethod public void writeAudioChunk(PluginCall call) { withService(call, service -> service.writeAudioChunk(call.getData())); }
    /** 删除不再被当前或下一首引用的转存文件。 */
    @PluginMethod public void removeAudioFile(PluginCall call) {
        withService(call, service -> { service.removeAudioFile(call.getString("source", "")); return new JSObject(); });
    }

    /** 仅分派汽水、波点的公开业务结果，原始凭据留在私有协议宿主。 */
    @PluginMethod public void requestPlatformMusic(PluginCall call) {
        handler.post(() -> {
            if (destroyed) { call.reject("页面已销毁", "HOST_DESTROYED"); return; }
            if (platformMusicHost == null) platformMusicHost = new PlatformMusicHost(getContext());
            JSONObject params = call.getData().optJSONObject("params");
            platformMusicHost.request(call.getString("provider", ""), call.getString("operation", ""),
                    params == null ? new JSONObject() : params, call::resolve);
        });
    }

    /** 原样发送三家官方音乐协议字节，不根据 JSON Content-Type 猜测或改写二进制。 */
    @PluginMethod public void rawMusicRequest(PluginCall call) {
        musicHttpExecutor.execute(() -> {
            try {
                JSObject data = call.getData();
                Map<String, String> headers = new LinkedHashMap<>();
                JSONObject supplied = data.optJSONObject("headers");
                if (supplied != null) {
                    java.util.Iterator<String> names = supplied.keys();
                    while (names.hasNext()) { String name = names.next(); headers.put(name, supplied.optString(name, "")); }
                }
                String encoded = data.optString("data", "");
                if (encoded.length() > MusicHttp.MAX_RESPONSE * 4L / 3 + 8) throw new IllegalArgumentException("音乐请求正文过大");
                String dataType = data.optString("dataType", "");
                byte[] body = !data.has("data") ? null : "file".equals(dataType) || "base64".equals(dataType)
                        ? Base64.decode(encoded, Base64.DEFAULT) : encoded.getBytes(StandardCharsets.UTF_8);
                MusicHttp.Response response = MusicHttp.request(data.optString("url", ""),
                        data.optString("method", "GET").toUpperCase(Locale.ROOT), headers, body, data.optBoolean("disableRedirects", false));
                JSObject result = new JSObject();
                JSObject responseHeaders = new JSObject();
                for (Map.Entry<String, List<String>> entry : response.headers.entrySet()) {
                    if (entry.getKey() == null || entry.getValue() == null) continue;
                    List<String> values = entry.getValue();
                    responseHeaders.put(entry.getKey(), values.size() == 1 ? values.get(0) : new JSArray(values));
                }
                result.put("status", response.status);
                result.put("headers", responseHeaders);
                result.put("data", Base64.encodeToString(response.data, Base64.NO_WRAP));
                result.put("url", response.url);
                call.resolve(result);
            } catch (Exception exception) {
                Log.w(FoliaPlaybackService.TAG, String.format(Locale.ROOT, "音乐字节请求失败 type=%s", exception.getClass().getSimpleName()));
                call.reject("音乐接口请求失败：" + exception.getClass().getSimpleName(), "MUSIC_HTTP_FAILED");
            }
        });
    }

    /** 返回全部车机偏好，默认不自动抢占播放或界面。 */
    /** 配置只返回脱敏状态；解密失败时不返回明文或伪装为已配置。 */
    @PluginMethod public void getAiSettings(PluginCall call) {
        try { call.resolve(encryptedAiSettings.publicSettings()); }
        catch (Exception exception) { call.reject("AI settings could not be read"); }
    }

    /** AI配置独立加密存储，不进入WebStorage或音乐会话。 */
    @PluginMethod public void saveAiSettings(PluginCall call) {
        try {
            JSObject result = encryptedAiSettings.save(call.getObject("settings", new JSObject()), call.getString("clearKey"));
            call.getData().remove("settings");
            Log.i("AndroidAI", "[AndroidAI] AI配置已加密保存");
            call.resolve(result);
        } catch (Exception exception) { call.reject("AI settings could not be saved"); }
    }

    /** 使用Capacitor现有HTTP实现；已存凭据仅在原生注入，禁止重定向携带密钥。 */
    @PluginMethod public void requestAi(PluginCall call) {
        aiHttpExecutor.execute(() -> {
            try {
                String protocol = call.getString("protocol", "");
                String keyName = call.getString("keyName", "");
                String method = call.getString("method", "POST");
                if (!("GET".equals(method) || "POST".equals(method)) || !("gemini".equals(protocol) || "openai".equals(protocol) || "anthropic".equals(protocol))
                        || ("gemini".equals(protocol) != "GEMINI_API_KEY".equals(keyName))) throw new IllegalArgumentException("AI请求无效");
                String key = encryptedAiSettings.requestKey(keyName, call.getString("url", ""), call.getString("apiKey"));
                JSObject headers = new JSObject().put("Content-Type", "application/json");
                if ("gemini".equals(protocol)) headers.put("x-goog-api-key", key);
                else if ("anthropic".equals(protocol)) headers.put("x-api-key", key).put("anthropic-version", "2023-06-01");
                else headers.put("Authorization", "Bearer " + key);
                call.getData().put("headers", headers);
                call.getData().put("disableRedirects", true);
                call.getData().put("connectTimeout", 15000);
                call.getData().put("readTimeout", 120000);
                call.getData().put("responseType", "json");
                JSObject response = com.getcapacitor.plugin.util.HttpRequestHandler.request(call, method, getBridge());
                // 不向JS返回请求头、URL或被上游反射的密钥。
                JSObject safe = new JSObject().put("status", response.optInt("status"));
                Object data = response.opt("data");
                String escapedKey = JSONObject.quote(key);
                safe.put("data", data == null ? JSONObject.NULL : data.toString().replace(key, "[redacted]")
                        .replace(escapedKey.substring(1, escapedKey.length() - 1), "[redacted]"));
                Log.i("AndroidAI", "[AndroidAI] AI请求完成 HTTP " + response.optInt("status"));
                call.resolve(safe);
            } catch (Exception exception) { call.reject("AI request failed; check endpoint, model and API key"); }
            finally {
                Object activeConnection = call.getData().opt("activeCapacitorHttpUrlConnection");
                if (activeConnection instanceof com.getcapacitor.plugin.util.CapacitorHttpUrlConnection) {
                    ((com.getcapacitor.plugin.util.CapacitorHttpUrlConnection) activeConnection).disconnect();
                }
                call.getData().remove("apiKey");
                call.getData().remove("headers");
                call.getData().remove("activeCapacitorHttpUrlConnection");
            }
        });
    }

    @PluginMethod public void getPreferences(PluginCall call) { call.resolve(preferences()); }

    /** 只修改显式传入的开关，返回完整偏好。 */
    @PluginMethod public void setPreferences(PluginCall call) {
        SharedPreferences.Editor editor = getContext().getSharedPreferences(FoliaPlaybackService.PREFS, Context.MODE_PRIVATE).edit();
        for (String key : new String[]{"autoStart", "showOnStart", "autoResume"}) {
            if (call.getData().has(key)) editor.putBoolean(key, call.getData().optBoolean(key, false));
        }
        editor.apply();
        call.resolve(preferences());
        Log.i(FoliaPlaybackService.TAG, "已保存车机启动偏好");
    }

    /** 读取设备和实际 WebView 版本，供用户诊断。 */
    @PluginMethod public void getDeviceInfo(PluginCall call) {
        handler.post(() -> {
            JSObject result = new JSObject();
            result.put("sdkInt", Build.VERSION.SDK_INT);
            result.put("manufacturer", Build.MANUFACTURER);
            result.put("model", Build.MODEL);
            JSArray abis = new JSArray();
            for (String abi : Build.SUPPORTED_ABIS) abis.put(abi);
            result.put("abis", abis);
            DisplayMetrics metrics = getContext().getResources().getDisplayMetrics();
            result.put("width", metrics.widthPixels);
            result.put("height", metrics.heightPixels);
            result.put("density", metrics.density);
            PackageInfo webViewPackage = Build.VERSION.SDK_INT >= 26 ? WebView.getCurrentWebViewPackage() : null;
            result.put("webViewVersion", webViewPackage == null ? "unknown" : webViewPackage.versionName);
            try {
                PackageInfo installed = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
                result.put("versionName", installed.versionName);
                result.put("versionCode", PackageInfoCompat.getLongVersionCode(installed));
            }
            catch (Exception exception) { result.put("versionName", "unknown"); }
            result.put("bootStatus", getContext().getSharedPreferences(FoliaPlaybackService.PREFS, Context.MODE_PRIVATE)
                    .getString("bootStatus", "尚未接收到开机事件"));
            call.resolve(result);
        });
    }

    /** 使用应用私有缓存下载新版，不申请公共存储权限。 */
    @PluginMethod public void downloadCarUpdate(PluginCall call) {
        prepareCarUpdate(call, false);
    }

    /** 安装前重新验证下载内容，只允许用户在系统界面完成安装。 */
    @PluginMethod public void installCarUpdate(PluginCall call) {
        prepareCarUpdate(call, true);
    }

    private void prepareCarUpdate(PluginCall call, boolean install) {
        String version = call.getString("version", "");
        // 与目录操作串行读写，避免占用播放请求线程或把安装包跨桥传输。
        directoryExecutor.execute(() -> {
            try {
                CarUpdate update = new CarUpdate(version, call.getInt("size", 0), call.getString("sha256", ""));
                Log.i(FoliaPlaybackService.TAG, String.format(Locale.ROOT, "车机更新 version=%s install=%s", version, install));
                java.io.File file = update.prepare(getContext(), install, percent -> {
                    JSObject progress = new JSObject();
                    progress.put("version", version);
                    progress.put("percent", percent);
                    notifyListeners("carUpdateProgress", progress);
                });
                if (!install) {
                    Log.i(FoliaPlaybackService.TAG, String.format(Locale.ROOT, "更新包校验通过 version=%s", version));
                    call.resolve();
                    return;
                }
                handler.post(() -> {
                    if (destroyed) { call.reject("页面已销毁", "UPDATE_INSTALL"); return; }
                    try {
                        boolean permissionRequired = CarUpdate.openInstaller(getActivity(), file);
                        JSObject result = new JSObject();
                        result.put("permissionRequired", permissionRequired);
                        call.resolve(result);
                    } catch (RuntimeException e) {
                        Log.w(FoliaPlaybackService.TAG, String.format(Locale.ROOT, "打开系统安装界面失败 type=%s", e.getClass().getSimpleName()));
                        call.reject("系统限制安装", "UPDATE_INSTALL");
                    }
                });
            } catch (Exception e) {
                // 网络异常可能包含临时下载链接，日志只记录阶段和类型。
                Log.w(FoliaPlaybackService.TAG, String.format(Locale.ROOT, "更新处理失败 install=%s type=%s", install, e.getClass().getSimpleName()));
                if (e instanceof IllegalArgumentException) call.reject("更新包校验失败", "UPDATE_INVALID");
                else call.reject("读取更新包失败", install ? "UPDATE_MISSING" : "UPDATE_DOWNLOAD");
            }
        });
    }

    /** 歌单和设置只可导出到用户本次在系统选择器中选定的新文档。 */
    @PluginMethod public void saveJsonDocument(PluginCall call) {
        String name = call.getString("name", "");
        String json = call.getString("json", "");
        if (!name.matches("[a-zA-Z0-9][a-zA-Z0-9._-]{0,120}\\.json") || json.isEmpty() || json.length() > 32 * 1024 * 1024) {
            call.reject("文档名称或内容无效", "INVALID_DOCUMENT");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType("application/json").putExtra(Intent.EXTRA_TITLE, name);
        if (pendingJsonDocument != null) {
            call.reject("文档仍在保存", "DOCUMENT_BUSY");
            return;
        }
        call.getData().remove("json");
        pendingJsonDocument = json;
        try {
            startActivityForResult(call, intent, "jsonDocumentPicked");
        } catch (ActivityNotFoundException | SecurityException exception) {
            pendingJsonDocument = null;
            Log.w(FoliaPlaybackService.TAG, String.format(Locale.ROOT, "系统文档选择器不可用 type=%s", exception.getClass().getSimpleName()));
            call.reject("无法使用系统文档选择器", "DOCUMENT_PICKER_UNAVAILABLE");
        }
    }

    @ActivityCallback private void jsonDocumentPicked(PluginCall call, ActivityResult result) {
        String json = pendingJsonDocument;
        pendingJsonDocument = null;
        if (call == null) return;
        JSObject response = new JSObject();
        if (result.getResultCode() != Activity.RESULT_OK) {
            response.put("saved", false);
            call.resolve(response);
            return;
        }
        Uri uri = result.getData() == null ? null : result.getData().getData();
        if (json == null || uri == null || !"content".equals(uri.getScheme())) {
            call.reject("无效文档位置", "INVALID_DOCUMENT");
            return;
        }
        directoryExecutor.execute(() -> {
            try (OutputStream output = getContext().getContentResolver().openOutputStream(uri, "wt")) {
                if (output == null) throw new IllegalStateException("无法写入文档");
                output.write(json.getBytes(StandardCharsets.UTF_8));
            } catch (Exception exception) {
                Log.e(FoliaPlaybackService.TAG, String.format(Locale.ROOT, "写入文档失败 type=%s", exception.getClass().getSimpleName()));
                call.reject("写入文档失败", "DOCUMENT_WRITE_FAILED");
                return;
            }
            Log.i(FoliaPlaybackService.TAG, "系统文档已保存");
            response.put("saved", true);
            call.resolve(response);
        });
    }

    /** 使用系统选择器授权目录，不请求整个共享存储权限。 */
    @PluginMethod public void pickDirectory(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
        startActivityForResult(call, intent, "directoryPicked");
    }

    @ActivityCallback private void directoryPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            call.reject("未选择目录", "DIRECTORY_CANCELLED");
            return;
        }
        try {
            Uri uri = data.getData();
            if ((data.getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION) == 0) throw new SecurityException("系统未授予读取权限");
            getContext().getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            DocumentFile directory = DocumentFile.fromTreeUri(getContext(), uri);
            JSObject response = new JSObject();
            response.put("uri", uri.toString());
            response.put("name", directory == null ? "" : directory.getName());
            response.put("rootName", directory == null ? "" : directory.getName());
            call.resolve(response);
        } catch (Exception exception) {
            Log.e(FoliaPlaybackService.TAG, String.format(Locale.ROOT, "保存目录授权失败 type=%s", exception.getClass().getSimpleName()));
            call.reject("无法保存目录读取授权，请重新选择目录", "DIRECTORY_PERMISSION");
        }
    }

    /** 在单独工作线程分批扫描元数据，拔盘或授权失效返回真实错误。 */
    @PluginMethod public void scanDirectory(PluginCall call) {
        String value = call.getString("uri", "");
        directoryExecutor.execute(() -> {
            try {
                Uri uri = Uri.parse(value);
                boolean permitted = getContext().getContentResolver().getPersistedUriPermissions().stream()
                        .anyMatch(permission -> permission.isReadPermission() && permission.getUri().equals(uri));
                if (!permitted) throw new SecurityException("没有已持久保存的目录读取授权");
                DocumentFile root = DocumentFile.fromTreeUri(getContext(), uri);
                if (root == null || !root.exists() || !root.canRead()) throw new IllegalStateException("目录不可访问");
                JSArray songs = new JSArray();
                JSArray batch = new JSArray();
                ArrayDeque<DocumentFile> directories = new ArrayDeque<>();
                ArrayDeque<String> paths = new ArrayDeque<>();
                directories.add(root);
                paths.add("");
                while (!directories.isEmpty()) {
                    if (Thread.currentThread().isInterrupted() || destroyed) throw new InterruptedException("扫描已停止");
                    DocumentFile directory = directories.remove();
                    String relative = paths.remove();
                    if (!directory.exists() || !directory.canRead()) throw new IllegalStateException("目录已断开");
                    DocumentFile[] children = directory.listFiles();
                    Map<String, DocumentFile> lyricFiles = new LinkedHashMap<>();
                    // 同目录只匹配同名歌词，优先使用常见的 LRC，不在扫描过程中另造歌词解析器。
                    for (String extension : new String[]{".lrc", ".vtt", ".ttml"}) {
                        for (DocumentFile child : children) {
                            String childName = child.getName() == null ? "" : child.getName().toLowerCase(Locale.ROOT);
                            if (child.isFile() && childName.endsWith(extension)) {
                                lyricFiles.putIfAbsent(childName.substring(0, childName.length() - extension.length()), child);
                            }
                        }
                    }
                    for (DocumentFile file : children) {
                        String name = file.getName() == null ? "" : file.getName();
                        if (file.isDirectory()) { directories.add(file); paths.add(relative + name + "/"); continue; }
                        String mime = file.getType();
                        if (!isAudio(mime, name)) continue;
                        JSObject song = readSong(file, relative + name, mime);
                        String stem = name.replaceFirst("\\.[^.]+$", "").toLowerCase(Locale.ROOT);
                        DocumentFile lyricFile = lyricFiles.get(stem);
                        if (lyricFile != null) readLyric(song, lyricFile);
                        songs.put(song);
                        batch.put(song);
                        if (batch.length() >= 50) { scanBatch(batch, false); batch = new JSArray(); }
                    }
                }
                // 某些 DocumentsProvider 拔盘后 listFiles 返回空，最后再次验证根目录避免伪造空成功。
                if (!root.exists() || !root.canRead()) throw new IllegalStateException("目录已断开");
                scanBatch(batch, true);
                JSObject response = new JSObject();
                response.put("songs", songs);
                response.put("rootName", root.getName() == null ? "" : root.getName());
                call.resolve(response);
                Log.i(FoliaPlaybackService.TAG, String.format(Locale.ROOT, "目录扫描完成 songs=%d", songs.length()));
            } catch (Exception exception) {
                Log.e(FoliaPlaybackService.TAG, String.format(Locale.ROOT, "目录扫描失败 type=%s", exception.getClass().getSimpleName()));
                call.reject("目录无法读取，请检查 U 盘连接并重新授权", "DIRECTORY_UNAVAILABLE");
            }
        });
    }

    private JSObject readSong(DocumentFile file, String relativePath, String mimeType) throws Exception {
        if (!file.exists() || !file.canRead()) throw new IllegalStateException("歌曲不可访问");
        JSObject song = new JSObject();
        String name = file.getName() == null ? "" : file.getName();
        song.put("uri", file.getUri().toString());
        song.put("name", name);
        song.put("title", name.replaceFirst("\\.[^.]+$", ""));
        song.put("artist", "");
        song.put("album", "");
        song.put("duration", 0);
        song.put("size", file.length());
        song.put("mimeType", mimeType == null ? "application/octet-stream" : mimeType);
        song.put("lastModified", file.lastModified());
        song.put("relativePath", relativePath);
        MediaMetadataRetriever retriever = new MediaMetadataRetriever();
        try {
            retriever.setDataSource(getContext(), file.getUri());
            putMetadata(song, "title", retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE));
            putMetadata(song, "artist", retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST));
            putMetadata(song, "album", retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUM));
            String duration = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
            if (duration != null) song.put("duration", Long.parseLong(duration));
        } catch (RuntimeException exception) {
            // 无标签/格式损坏仍可导入文件名；文件已断开则必须让整通扫描失败。
            if (!file.exists() || !file.canRead()) throw exception;
            song.put("metadataError", "无法读取音频标签");
            Log.w(FoliaPlaybackService.TAG, String.format(Locale.ROOT, "读取歌曲标签失败 type=%s", exception.getClass().getSimpleName()));
        } finally { retriever.release(); }
        return song;
    }

    private static boolean isAudio(String mime, String name) {
        return (mime != null && mime.startsWith("audio/")) || name.toLowerCase(Locale.ROOT)
                .matches(".*\\.(mp3|flac|m4a|aac|ogg|opus|wav|wma|ape|alac|aiff)$");
    }

    private void readLyric(JSObject song, DocumentFile file) {
        try {
            if (file.length() > 1024 * 1024) throw new java.io.IOException("歌词超过 1MiB 上限");
            try (InputStream input = getContext().getContentResolver().openInputStream(file.getUri());
                    ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                if (input == null) throw new java.io.IOException("歌词不可读取");
                byte[] buffer = new byte[8192];
                int read;
                int size = 0;
                while ((read = input.read(buffer)) != -1) {
                    size += read;
                    if (size > 1024 * 1024) throw new java.io.IOException("歌词超过 1MiB 上限");
                    output.write(buffer, 0, read);
                }
                byte[] bytes = output.toByteArray();
                String text;
                if (bytes.length >= 2 && ((bytes[0] == (byte) 0xff && bytes[1] == (byte) 0xfe)
                        || (bytes[0] == (byte) 0xfe && bytes[1] == (byte) 0xff))) {
                    text = new String(bytes, StandardCharsets.UTF_16);
                } else text = new String(bytes, StandardCharsets.UTF_8).replaceFirst("^\\uFEFF", "");
                String name = file.getName() == null ? "" : file.getName().toLowerCase(Locale.ROOT);
                song.put("lyricText", text);
                song.put("lyricFormat", name.endsWith(".ttml") ? "ttml" : name.endsWith(".vtt") ? "vtt" : "lrc");
            }
        } catch (Exception exception) {
            // 单个旁挂歌词失败不影响歌曲导入；外层仍再次检查根目录授权和设备连接。
            Log.w(FoliaPlaybackService.TAG, String.format(Locale.ROOT, "旁挂歌词不可读取 type=%s", exception.getClass().getSimpleName()));
        }
    }

    private static void putMetadata(JSObject target, String key, String value) {
        if (value != null && !value.trim().isEmpty()) target.put(key, value);
    }

    private void scanBatch(JSArray songs, boolean done) {
        JSObject event = new JSObject();
        event.put("songs", songs);
        event.put("done", done);
        notifyListeners("directoryScan", event);
    }

    private JSObject preferences() {
        SharedPreferences preferences = getContext().getSharedPreferences(FoliaPlaybackService.PREFS, Context.MODE_PRIVATE);
        JSObject result = new JSObject();
        for (String key : new String[]{"autoStart", "showOnStart", "autoResume"}) result.put(key, preferences.getBoolean(key, false));
        return result;
    }

    private void requireDeck(PluginCall call, FoliaPlaybackService service) {
        String requested = call.getData().optString("deckId", "");
        String current = youtubeSelected ? officialYoutubePlayback.currentDeckId() : service.state().optString("deckId");
        if (!requested.isEmpty() && !requested.equals(current)) {
            throw new IllegalArgumentException("当前音轨已切换，请重新读取播放状态");
        }
    }

    private interface ServiceOperation { JSObject run(FoliaPlaybackService service) throws Exception; }

    private JSObject stampPlaybackState(JSObject state) {
        state.put("stateSequence", ++bridgeStateSequence);
        state.put("backend", OfficialYoutubePlayback.videoId(state.optString("source", "")) == null ? "media3" : "youtube-official");
        return state;
    }

    private void publishAction(String action) {
        JSObject event = new JSObject(); event.put("action", action); notifyListeners("mediaAction", event);
    }

    private JSObject preparedYoutube(JSObject data) {
        JSObject next = data;
        if (!next.has("deckId")) next.put("deckId", youtubeSelected ? officialYoutubePlayback.currentDeckId() : "main");
        next.put("position", 0); next.put("playWhenReady", true); next.put("loop", false);
        return next;
    }

    /** 官方视频和 Media3 的切换先停旧声音，再准备新后端；控制URI从不进入Media3或缓存。 */
    private void selectYoutube(FoliaPlaybackService service, JSObject data) {
        if (OfficialYoutubePlayback.videoId(data.optString("source", "")) == null) throw new IllegalArgumentException("YouTube 控制标识无效");
        youtubeSelected = true; nextYoutube = null;
        service.setVolume(0, true); service.pause(); service.setNext(new JSObject());
        if (officialYoutubePlayback == null) officialYoutubePlayback = new OfficialYoutubePlayback(state -> {
            if (!destroyed && youtubeSelected) notifyListeners("playbackState", stampPlaybackState(state));
        }, next -> {
            if (!youtubeSelected || !officialYoutubePlayback.isForeground() || playbackService == null) return;
            JSObject prepared = preparedYoutube(next);
            if (OfficialYoutubePlayback.videoId(prepared.optString("source", "")) != null) {
                selectYoutube(playbackService, prepared); officialYoutubePlayback.play(getActivity());
            } else {
                officialYoutubePlayback.stop(); youtubeSelected = false;
                playbackService.load(prepared); playbackService.setVolume(requestedVolume, requestedMuted);
            }
            publishAction("nexttrack");
        });
        officialYoutubePlayback.setVolume(requestedVolume, requestedMuted);
        officialYoutubePlayback.load(data);
    }

    private void withService(PluginCall call, ServiceOperation operation) {
        handler.post(() -> {
            Runnable execute = () -> {
                if (destroyed || playbackService == null) { call.reject("原生播放服务不可用", "SERVICE_UNAVAILABLE"); return; }
                try {
                    JSObject result = operation.run(playbackService);
                    call.resolve(result.has("requestId") && result.has("playing") ? stampPlaybackState(result) : result);
                }
                catch (Exception exception) {
                    Log.e(FoliaPlaybackService.TAG, String.format(Locale.ROOT, "原生操作失败 method=%s type=%s", call.getMethodName(), exception.getClass().getSimpleName()));
                    call.reject(exception.getMessage() == null ? "原生操作失败" : exception.getMessage(), "NATIVE_OPERATION_FAILED");
                }
            };
            if (playbackService != null) execute.run();
            else if (bound) {
                waiting.add(execute);
                handler.postDelayed(() -> { if (waiting.remove(execute)) call.reject("连接原生播放服务超时", "SERVICE_TIMEOUT"); }, 10000);
            } else call.reject("无法连接原生播放服务", "SERVICE_UNAVAILABLE");
        });
    }

    @Override protected void handleOnDestroy() {
        destroyed = true;
        if (platformMusicHost != null) platformMusicHost.destroy();
        if (officialYoutubePlayback != null) handler.post(() -> officialYoutubePlayback.stop());
        handler.post(() -> {
            if (playbackService != null) playbackService.removeListener(listener);
            if (bound) getContext().unbindService(connection);
            bound = false;
            playbackService = null;
            for (Runnable pending : waiting) pending.run();
            waiting.clear();
            handler.removeCallbacksAndMessages(null);
        });
        directoryExecutor.shutdownNow();
        musicHttpExecutor.shutdownNow();
        aiHttpExecutor.shutdownNow();
        super.handleOnDestroy();
    }
}
