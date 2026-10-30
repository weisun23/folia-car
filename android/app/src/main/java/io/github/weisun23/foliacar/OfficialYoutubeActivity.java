package io.github.weisun23.foliacar;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import com.getcapacitor.JSObject;
import org.json.JSONObject;
import java.io.ByteArrayInputStream;

/** 可见的 YouTube 官方 IFrame 播放器；没有 JavascriptInterface，失去前台立即销毁视频。 */
public final class OfficialYoutubeActivity extends Activity {
    private final Handler handler = new Handler(Looper.getMainLooper());
    private OfficialYoutubePlayback playback;
    private WebView webView;
    private TextView statusText;
    private long openedAt;
    private boolean closed;
    private boolean timeoutReported;
    private final Runnable poll = new Runnable() {
        @Override public void run() {
            if (closed || webView == null || playback == null) return;
            // 网络加载未提交时 evaluateJavascript 的回调也可能迟到；原生超时不能依赖该回调。
            if (!timeoutReported && !playback.hasReadyPlayer() && System.currentTimeMillis() - openedAt > 30000) {
                timeoutReported = true;
                playback.loadFailed(OfficialYoutubeActivity.this, getString(R.string.youtube_player_unavailable));
            }
            long generation = playback.generation();
            webView.evaluateJavascript("window.foliaYoutubeSnapshot?window.foliaYoutubeSnapshot():null", value -> {
                if (closed || playback == null) return;
                try { if (value != null && !"null".equals(value)) playback.acceptSnapshot(OfficialYoutubeActivity.this, generation, new JSONObject(value)); }
                catch (Exception exception) { /* 初始化期间没有可读播放器，保留最近一次真实状态。 */ }
            });
            handler.postDelayed(this, 500);
        }
    };

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        playback = OfficialYoutubePlayback.selected(getIntent().getStringExtra("playbackToken"));
        if (playback == null) { finish(); return; }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        LinearLayout layout = new LinearLayout(this); layout.setOrientation(LinearLayout.VERTICAL);
        statusText = new TextView(this); statusText.setText(R.string.youtube_foreground_note); statusText.setPadding(20, 12, 20, 12);
        layout.addView(statusText, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        LinearLayout buttons = new LinearLayout(this);
        Button external = new Button(this); external.setText(R.string.youtube_open_official_app); external.setOnClickListener(view -> openOfficialApp());
        Button close = new Button(this); close.setText(R.string.youtube_close_player); close.setOnClickListener(view -> stopAndFinish());
        buttons.addView(external, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        buttons.addView(close, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        layout.addView(buttons);
        webView = new WebView(this);
        layout.addView(webView, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        setContentView(layout);
        configureWebView();
        playback.attach(this);
        openedAt = System.currentTimeMillis();
        String origin = "https://" + getPackageName() + "/";
        // YouTube 官方 Android 嵌入要求以应用包名HTTPS origin标识来源；baseURL同时设置真实Referer。
        webView.loadDataWithBaseURL(origin, playerHtml(origin, playback.configuration("play")), "text/html", "UTF-8", origin);
        handler.post(poll);
    }

    @SuppressWarnings("SetJavaScriptEnabled")
    private void configureWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true); settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false); settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false); settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setDomStorageEnabled(false); settings.setSupportMultipleWindows(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, false);
        webView.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return request.isForMainFrame() || !"https".equalsIgnoreCase(request.getUrl().getScheme());
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                String scheme = request.getUrl().getScheme();
                if ("https".equalsIgnoreCase(scheme) || "blob".equalsIgnoreCase(scheme) || "data".equalsIgnoreCase(scheme)) return null;
                return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden", java.util.Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, android.webkit.WebResourceError error) {
                if (!closed && request.isForMainFrame()) playback.loadFailed(OfficialYoutubeActivity.this, getString(R.string.youtube_player_unavailable));
            }
            @Override public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
                if (!closed) { playback.loadFailed(OfficialYoutubeActivity.this, getString(R.string.youtube_player_unavailable)); stopAndFinish(); }
                return true;
            }
        });
    }

    /** 命令仅含应用生成的视频ID、有限数值与固定动作；不把远程页面回调变成Native权限。 */
    void command(JSObject command) {
        if (!closed && webView != null) webView.evaluateJavascript("window.foliaYoutubeControl&&window.foliaYoutubeControl(" + command + ")", null);
    }

    void stopAndFinish() { closePlayer(); finish(); }

    /** 无法加载时在当前前台界面显示原因，并保留官方应用和关闭按钮。 */
    void showLoadFailure(String message) { if (!closed && statusText != null) statusText.setText(message); }

    private void openOfficialApp() {
        String videoId = OfficialYoutubePlayback.videoId(playback.state().optString("source", ""));
        for (String packageName : new String[]{"com.google.android.apps.youtube.music", "com.google.android.youtube"}) {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse("https://www.youtube.com/watch?v=" + videoId)).setPackage(packageName);
            try { startActivity(intent); stopAndFinish(); return; }
            catch (ActivityNotFoundException exception) { /* 尝试另一家官方播放器；不把打开应用计作已播放。 */ }
        }
        Toast.makeText(this, R.string.youtube_official_app_missing, Toast.LENGTH_LONG).show();
    }

    private void closePlayer() {
        if (closed) return;
        closed = true; handler.removeCallbacksAndMessages(null);
        if (playback != null) playback.background(this);
        if (webView != null) {
            webView.evaluateJavascript("try{if(window.player){player.pauseVideo();player.destroy();}}catch(e){}", null);
            webView.stopLoading(); webView.onPause(); webView.loadUrl("about:blank");
            ViewGroup parent = (ViewGroup) webView.getParent(); if (parent != null) parent.removeView(webView);
            webView.destroy(); webView = null;
        }
    }

    @Override protected void onPause() { closePlayer(); super.onPause(); if (!isFinishing()) finish(); }
    @Override protected void onDestroy() { closePlayer(); super.onDestroy(); }

    private static String playerHtml(String origin, JSObject initial) {
        return "<!doctype html><html><head><meta name=viewport content=\"width=device-width,initial-scale=1\">"
                + "<meta http-equiv=Content-Security-Policy content=\"default-src 'none'; script-src 'unsafe-inline' https://www.youtube.com; "
                + "style-src 'unsafe-inline'; frame-src https://www.youtube.com https://www.youtube-nocookie.com\">"
                + "<style>html,body,#player{margin:0;width:100%;height:100%;background:#000}iframe{border:0}</style></head><body><div id=player></div>"
                + "<script>var player,ready=false,lastError='',configured='',pending=" + initial + ";"
                + "function apply(c){pending=c;if(!ready||!player)return;var reload=configured!==c.videoId||c.kind==='restart'||c.kind==='cue';"
                + "if(reload){configured=c.videoId;var target={videoId:c.videoId,startSeconds:c.kind==='restart'?0:c.start};"
                + "if(c.play&&c.kind!=='cue'&&c.kind!=='pause')player.loadVideoById(target);else player.cueVideoById(target);}"
                + "player.setVolume(c.volume);if(c.muted)player.mute();else player.unMute();"
                + "if(c.kind==='pause')player.pauseVideo();else if(c.kind==='play'&&!reload)player.playVideo();"
                + "else if(c.kind==='seek')player.seekTo(c.start,true);}"
                + "window.foliaYoutubeControl=apply;window.foliaYoutubeSnapshot=function(){var s=ready?player.getPlayerState():-1,d=ready?player.getVideoData():{};"
                + "return {ready:ready,videoId:d.video_id||'',state:s,position:ready?player.getCurrentTime():0,duration:ready?player.getDuration():0,error:s===1?'':lastError};};"
                + "window.onYouTubeIframeAPIReady=function(){player=new YT.Player('player',{width:'100%',height:'100%',videoId:pending.videoId,"
                + "playerVars:{autoplay:0,controls:1,playsinline:1,fs:0,origin:" + JSONObject.quote(origin.substring(0, origin.length() - 1)) + "},"
                + "events:{onReady:function(){ready=true;apply(pending);},onError:function(e){lastError=String(e.data);},"
                + "onAutoplayBlocked:function(){lastError='autoplay-blocked';}}});};</script><script src=\"https://www.youtube.com/iframe_api\"></script></body></html>";
    }
}
