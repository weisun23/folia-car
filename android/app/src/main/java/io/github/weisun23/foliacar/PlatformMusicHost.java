package io.github.weisun23.foliacar;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.function.Consumer;

/** 按需运行本包协议脚本的私有 WebView；其票据、签名密钥与 HTTP 桥不挂到根页面。 */
final class PlatformMusicHost {
    private static final String TAG = "FoliaPlatformHost";
    private static final String ORIGIN = "https://folia-protocol.localhost/";
    private static final long JOB_TIMEOUT_MS = 45000;
    private static final Set<String> COMMON_OPERATIONS = new HashSet<>(Arrays.asList("search", "song_detail", "audio", "lyrics",
            "login_qr_key", "login_qr_create", "login_qr_check", "login_qr_cancel", "login_status", "logout", "user_playlists",
            "liked_songs", "playlist_detail", "playlist_tracks", "artist_detail", "artist_songs", "like_song"));
    private static final Set<String> QISHUI_OPERATIONS = new HashSet<>(Arrays.asList("search_playlists", "feed", "feed_modes",
            "playlist_add_tracks", "playlist_remove_tracks", "recent_played", "check_tracks", "dislike_song"));
    private static final Set<String> BODIAN_OPERATIONS = new HashSet<>(Arrays.asList("user_albums", "album_detail", "album_tracks",
            "artist_albums", "recommendations", "home_module", "ai_playlist_detail", "personal_fm", "playlist_tracks_add", "playlist_tracks_del"));
    private static final Set<String> PRIVATE_FIELDS = new HashSet<>(Arrays.asList("session", "ticket", "guardkey", "guardcert",
            "guardtssign", "privatekey", "accesscode", "accesstoken", "refreshtoken", "clienttoken", "credential", "authorization", "cookie", "password"));
    private final Context context;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ExecutorService httpExecutor = Executors.newFixedThreadPool(3);
    private final EncryptedMusicSessions encryptedMusicSessions;
    private final ArrayDeque<Job> queue = new ArrayDeque<>();
    private final Object lifecycle = new Object();
    private final java.util.ArrayList<Future<?>> httpRequests = new java.util.ArrayList<>();
    private WebView webView;
    private boolean ready;
    private volatile boolean destroyed;
    private long generation;
    private final Map<String, Job> active = new LinkedHashMap<>();

    PlatformMusicHost(Context context) {
        this.context = context.getApplicationContext();
        encryptedMusicSessions = new EncryptedMusicSessions(this.context);
    }

    /** 接收业务分派，未登录的启动状态查询不创建协议 WebView。 */
    void request(String provider, String operation, JSONObject params, Consumer<JSObject> complete) {
        handler.post(() -> {
            if (destroyed) { complete.accept(error("unavailable", "协议宿主已销毁")); return; }
            if (!isAllowedOperation(provider, operation)) { complete.accept(error("unsupported", "不支持的音乐业务操作")); return; }
            if (params.toString().length() > 256 * 1024 || containsPrivateFields(params, 0)) {
                complete.accept(error("unsupported", "业务参数包含不允许的内容")); return;
            }
            if ("login_status".equals(operation)) {
                try {
                    if (encryptedMusicSessions.read(provider).isNull("session")) {
                        JSObject packet = new JSObject(); packet.put("ok", true); packet.put("data", JSONObject.NULL);
                        complete.accept(packet); return;
                    }
                } catch (Exception exception) { complete.accept(error("storage", "无法读取加密账号状态")); return; }
            }
            if (queue.size() + active.size() >= 64) { complete.accept(error("unavailable", "协议请求队列已满")); return; }
            Job job = new Job(provider, operation, params.toString(), complete);
            queue.add(job);
            handler.postDelayed(job.timeout, JOB_TIMEOUT_MS);
            try { if (webView == null) createWebView(); dispatch(); }
            catch (Exception exception) { reset("unavailable", "无法启动私有协议宿主"); }
        });
    }

    static boolean isAllowedOperation(String provider, String operation) {
        if (operation == null || (!"qishui".equals(provider) && !"bodian".equals(provider))) return false;
        return COMMON_OPERATIONS.contains(operation) || ("qishui".equals(provider) ? QISHUI_OPERATIONS : BODIAN_OPERATIONS).contains(operation);
    }

    @SuppressWarnings("SetJavaScriptEnabled")
    private void createWebView() {
        synchronized (lifecycle) { generation++; }
        long ownerGeneration = generation;
        webView = new WebView(context);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setDomStorageEnabled(false);
        settings.setDatabaseEnabled(false);
        settings.setBlockNetworkLoads(true);
        settings.setBlockNetworkImage(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        webView.addJavascriptInterface(new ProtocolBridge(generation), "FoliaProtocolNative");
        String html = "<!doctype html><meta charset=utf-8><meta http-equiv=Content-Security-Policy content=\"default-src 'none'; "
                + "script-src https://folia-protocol.localhost; connect-src 'none'; frame-src 'none'; worker-src 'none'\">"
                + "<script src=\"https://folia-protocol.localhost/host.js\"></script>";
        webView.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) { return true; }
            @Override public boolean shouldOverrideUrlLoading(WebView view, String url) { return true; }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (isDocumentRequest(request.getUrl().toString(), request.getMethod(), request.isForMainFrame())) {
                    return new WebResourceResponse("text/html", "UTF-8", new ByteArrayInputStream(html.getBytes(StandardCharsets.UTF_8)));
                }
                if ((ORIGIN + "host.js").equals(request.getUrl().toString()) && "GET".equals(request.getMethod())) {
                    try { return new WebResourceResponse("application/javascript", "UTF-8", context.getAssets().open("public/platform-host/host.js")); }
                    catch (Exception exception) {
                        handler.post(() -> { if (!destroyed && generation == ownerGeneration) reset("unavailable", "协议资源不可用"); });
                    }
                }
                return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden", java.util.Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
            }
            @Override public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
                if (view == webView && generation == ownerGeneration) reset("unavailable", "协议运行环境已停止");
                return true;
            }
        });
        // 新 WebView 也会拦截 loadData 的 data: 主文档；使用完全由本包应答的固定 HTTPS 页面。
        webView.loadUrl(ORIGIN);
        Log.i(TAG, String.format(java.util.Locale.ROOT, "私有协议宿主已创建 generation=%d", generation));
    }

    /** 只允许本包的固定主文档，不放行任意 data: 页面或普通外部导航。 */
    static boolean isDocumentRequest(String url, String method, boolean mainFrame) {
        return mainFrame && "GET".equals(method) && ORIGIN.equals(url);
    }

    private void dispatch() {
        if (!ready || webView == null) return;
        while (!queue.isEmpty()) {
            Job job = queue.remove();
            synchronized (lifecycle) { active.put(job.id, job); }
            webView.evaluateJavascript("window.foliaProtocolRequest(" + JSONObject.quote(job.id) + "," + JSONObject.quote(job.provider)
                    + "," + JSONObject.quote(job.operation) + "," + JSONObject.quote(job.params) + ")", null);
        }
    }

    /** 超时必须终止运行环境，防止迟到任务写回账号或完成后续新请求。 */
    private void reset(String code, String message) {
        synchronized (lifecycle) {
            generation++;
            for (Future<?> request : httpRequests) request.cancel(true);
            httpRequests.clear();
            queue.addAll(active.values()); active.clear();
        }
        ready = false;
        if (webView != null) { webView.removeJavascriptInterface("FoliaProtocolNative"); webView.stopLoading(); webView.destroy(); webView = null; }
        while (!queue.isEmpty()) {
            Job job = queue.remove(); handler.removeCallbacks(job.timeout); job.complete.accept(error(code, message));
        }
        Log.i(TAG, String.format(java.util.Locale.ROOT, "私有协议宿主已停止 code=%s", code));
    }

    /** 页面销毁后拒绝所有等待任务，之后的回调和状态写入均失效。 */
    void destroy() {
        synchronized (lifecycle) { destroyed = true; generation++; }
        handler.post(() -> { reset("unavailable", "协议宿主已销毁"); httpExecutor.shutdownNow(); });
    }

    private static JSObject error(String code, String message) {
        JSObject detail = new JSObject(); detail.put("code", code); detail.put("message", message);
        JSObject packet = new JSObject(); packet.put("ok", false); packet.put("error", detail); return packet;
    }

    private static boolean containsPrivateFields(Object value, int depth) {
        if (depth > 64) return true;
        if (value instanceof JSONObject) {
            JSONObject object = (JSONObject) value;
            Iterator<String> keys = object.keys();
            while (keys.hasNext()) {
                String key = keys.next();
                if (PRIVATE_FIELDS.contains(key.toLowerCase(java.util.Locale.ROOT)) || containsPrivateFields(object.opt(key), depth + 1)) return true;
            }
        } else if (value instanceof JSONArray) {
            JSONArray array = (JSONArray) value;
            for (int index = 0; index < array.length(); index++) if (containsPrivateFields(array.opt(index), depth + 1)) return true;
        }
        return false;
    }

    private final class Job {
        final String id = UUID.randomUUID().toString();
        final String provider;
        final String operation;
        final String params;
        final Consumer<JSObject> complete;
        final Runnable timeout = () -> reset("network", "私有协议请求超时");
        Job(String provider, String operation, String params, Consumer<JSObject> complete) {
            this.provider = provider; this.operation = operation; this.params = params; this.complete = complete;
        }
    }

    /** 每个 WebView 有独立代际；旧实例的同步接口也必须通过存活检查。 */
    private final class ProtocolBridge {
        private final long ownerGeneration;
        ProtocolBridge(long ownerGeneration) { this.ownerGeneration = ownerGeneration; }
        private boolean current() { return !destroyed && generation == ownerGeneration; }
        private boolean activeProvider(String provider) {
            for (Job job : active.values()) if (job.provider.equals(provider)) return true;
            return false;
        }

        /** 仅向当前私有运行环境返回解密状态，错误不包含原始存档。 */
        @JavascriptInterface public String readState(String provider) {
            synchronized (lifecycle) {
                if (!current()) throw new IllegalStateException("协议宿主已失效");
                try { return encryptedMusicSessions.read(provider).toString(); }
                catch (Exception exception) { throw new IllegalStateException("无法读取加密账号状态"); }
            }
        }

        /** 同步认证加密和持久化，返回空字符串才代表协议可继续使用新状态。 */
        @JavascriptInterface public String writeState(String provider, String stateJson) {
            synchronized (lifecycle) {
                if (!current() || !activeProvider(provider)) return "协议会话已失效";
                try { encryptedMusicSessions.write(provider, stateJson); return ""; }
                catch (Exception exception) { return "无法保存加密账号状态"; }
            }
        }

        /** 仅本包资源初始化完成后才分派已排队业务。 */
        @JavascriptInterface public void ready() {
            handler.post(() -> { if (current()) { ready = true; dispatch(); } });
        }

        /** 匹配任务和运行环境代际，并在公开桥出口再次拒绝凭据字段。 */
        @JavascriptInterface public void complete(String jobId, String packetJson) {
            handler.post(() -> {
                if (!current() || !active.containsKey(jobId)) return;
                JSObject packet;
                try {
                    if (packetJson == null || packetJson.length() > MusicHttp.MAX_RESPONSE) throw new IllegalArgumentException();
                    packet = new JSObject(packetJson);
                    if (!(packet.opt("ok") instanceof Boolean) || (packet.optBoolean("ok") ? !packet.has("data") : packet.optJSONObject("error") == null)
                            || containsPrivateFields(packet, 0)) throw new IllegalArgumentException();
                } catch (Exception exception) { packet = error("invalid-response", "协议返回了无效业务结果"); }
                Job job;
                synchronized (lifecycle) { job = active.remove(jobId); httpRequests.removeIf(Future::isDone); }
                handler.removeCallbacks(job.timeout);
                job.complete.accept(packet);
                dispatch();
            });
        }

        /** 网络工作在独立线程执行，响应只回到创建它的私有运行环境。 */
        @JavascriptInterface public void requestHttp(String requestId, String provider, String requestJson) {
            synchronized (lifecycle) {
                if (!current() || !activeProvider(provider)) return;
                httpRequests.removeIf(Future::isDone);
                if (httpRequests.size() >= 128) return;
                httpRequests.add(httpExecutor.submit(() -> executeHttp(requestId, provider, requestJson)));
            }
        }

        private void executeHttp(String requestId, String provider, String requestJson) {
            JSObject result;
            try {
                if (requestJson == null || requestJson.length() > MusicHttp.MAX_RESPONSE * 4L / 3 + 65536) throw new IllegalArgumentException();
                JSONObject request = new JSONObject(requestJson);
                JSONObject supplied = request.optJSONObject("headers");
                Map<String, String> headers = new LinkedHashMap<>();
                if (supplied != null) {
                    Iterator<String> names = supplied.keys();
                    while (names.hasNext()) { String name = names.next(); headers.put(name, supplied.optString(name, "")); }
                }
                String encoded = request.optString("data", "");
                String dataType = request.optString("dataType", "");
                byte[] body = !request.has("data") ? null : "base64".equals(dataType) || "file".equals(dataType)
                        ? Base64.decode(encoded, Base64.DEFAULT) : encoded.getBytes(StandardCharsets.UTF_8);
                MusicHttp.Response response = MusicHttp.requestPlatform(provider, request.optString("url", ""),
                        request.optString("method", "GET").toUpperCase(java.util.Locale.ROOT), headers, body);
                result = new JSObject();
                JSObject responseHeaders = new JSObject();
                for (Map.Entry<String, List<String>> entry : response.headers.entrySet()) {
                    if (entry.getKey() == null || entry.getValue() == null) continue;
                    responseHeaders.put(entry.getKey(), entry.getValue().size() == 1 ? entry.getValue().get(0) : new JSArray(entry.getValue()));
                }
                result.put("status", response.status); result.put("headers", responseHeaders);
                result.put("data", Base64.encodeToString(response.data, Base64.NO_WRAP)); result.put("url", response.url);
            } catch (Exception | LinkageError exception) {
                result = new JSObject();
                JSObject detail = new JSObject(); detail.put("code", exception instanceof LinkageError ? "unavailable" : "network");
                detail.put("message", "音乐协议请求失败"); result.put("error", detail);
                Log.w(TAG, String.format(java.util.Locale.ROOT, "私有协议请求失败 provider=%s type=%s", provider, exception.getClass().getSimpleName()));
            }
            String responseJson = result.toString();
            handler.post(() -> {
                if (current() && webView != null) {
                    webView.evaluateJavascript("window.foliaProtocolHttpResult(" + JSONObject.quote(requestId) + "," + JSONObject.quote(responseJson) + ")", null);
                }
            });
        }
    }
}
