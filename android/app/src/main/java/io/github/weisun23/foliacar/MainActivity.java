package io.github.weisun23.foliacar;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.PluginHandle;
import android.os.Bundle;
import android.os.Build;
import android.view.View;
import android.view.ViewGroup;
import android.os.SystemClock;
import android.util.Log;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import com.getcapacitor.WebViewListener;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.graphics.Insets;
import androidx.annotation.OptIn;
import androidx.annotation.RequiresApi;
import androidx.media3.common.util.UnstableApi;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.text.TextUtils;
import android.widget.Toast;
import androidx.appcompat.app.AlertDialog;
import androidx.activity.OnBackPressedCallback;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** 安装车机桥、保留原生启动诊断，并使用实际系统边距适配旋转和分屏。 */
@OptIn(markerClass = UnstableApi.class)
public class MainActivity extends BridgeActivity {
    /** 开机显示窗口使用的内部标记，不作为新的设置或持久化键。 */
    static final String BOOT_LAUNCH_EXTRA = "io.github.weisun23.foliacar.BOOT_LAUNCH";
    private final PlaybackPolicy launchPlaybackPolicy = new PlaybackPolicy();
    /** BridgeActivity 首次load也会调用onNewIntent，必须排除这次框架回调。 */
    private boolean activityCreated;
    private static long lastRendererRecovery;
    private static int rendererRecoveries;
    /** 与 Android 兼容编译目标一致；更早内核保留原生诊断，不推断所有车机均已适配。 */
    private static final int MIN_BOOTSTRAP_WEBVIEW_MAJOR = 74;
    private String startupWebViewInfo = "unknown";
    private boolean startupDiagnosticsShown;
    /** 等待网页确认时忽略重复返回，避免同时关闭浮层和把任务移到后台。 */
    private boolean backNavigationPending;
    /** 暂停后只补一次原生绘制，窗口尚未获得焦点时保留请求。 */
    private boolean resumeDrawPending;
    private boolean activityResumed;

    /** 在业务脚本运行前核对实际 Chromium，旧内核仍能显示原生版本信息。 */
    @Override protected void load() {
        int major = 0;
        try {
            WebView webView = findViewById(com.getcapacitor.android.R.id.webview);
            PackageInfo provider = Build.VERSION.SDK_INT >= 26 ? WebView.getCurrentWebViewPackage() : null;
            if (provider != null) startupWebViewInfo = provider.packageName + " " + provider.versionName;
            // 厂商 WebView 的包版本不一定等于 Chromium 版本，用当前实例的 UA 判断兼容性。
            Matcher matcher = Pattern.compile("Chrome/(\\d+)[\\d.]*").matcher(webView.getSettings().getUserAgentString());
            if (matcher.find()) {
                major = Integer.parseInt(matcher.group(1));
                startupWebViewInfo += " / " + matcher.group();
            }
        } catch (RuntimeException exception) {
            Log.w("FoliaStartup", "读取当前网页内核版本失败，将继续尝试启动", exception);
        }
        if (major > 0 && major < MIN_BOOTSTRAP_WEBVIEW_MAJOR) {
            showStartupDiagnostics(getString(R.string.startup_webview_old, MIN_BOOTSTRAP_WEBVIEW_MAJOR), false);
            return;
        }
        super.load();
    }

    @Override public void onCreate(Bundle savedInstanceState) {
        Intent launchIntent = getIntent();
        boolean launcherIntent = isLauncherIntent(launchIntent);
        launchPlaybackPolicy.recordAppLaunch(savedInstanceState != null, launcherIntent,
                launchIntent != null && launchIntent.getBooleanExtra(BOOT_LAUNCH_EXTRA, false));
        registerPlugin(FoliaCarPlugin.class);
        super.onCreate(savedInstanceState);
        activityCreated = true;
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed() { handleSystemBack(); }
        });
        if (getBridge() == null) {
            if (!startupDiagnosticsShown) showStartupDiagnostics(getString(R.string.startup_webview_unavailable), false);
            return;
        }
        View content = findViewById(android.R.id.content);
        ViewCompat.setOnApplyWindowInsetsListener(content, (view, windowInsets) -> {
            Insets insets = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            view.setPadding(insets.left, insets.top, insets.right, insets.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        ViewCompat.requestApplyInsets(content);
        WebView startupView = getBridge().getWebView();
        startupView.postDelayed(() -> {
            if (isFinishing() || isDestroyed() || startupDiagnosticsShown) return;
            startupView.evaluateJavascript("(function(){var r=document.getElementById('root'),s=document.getElementById('app-splash');"
                    + "return !!r&&r.childElementCount>0&&(!s||s.classList.contains('is-hiding'));})()", ready -> {
                if (!"true".equals(ready) && !isFinishing() && !isDestroyed()) {
                    showStartupDiagnostics(getString(R.string.startup_not_ready), true);
                }
            });
        }, 30000);
        if (Build.VERSION.SDK_INT >= 26) getBridge().addWebViewListener(new WebViewListener() {
            @RequiresApi(26)
            @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                // 接管渲染进程退出，避免系统连同独立声音服务一起终止应用进程。
                long now = SystemClock.elapsedRealtime();
                rendererRecoveries = now - lastRendererRecovery > 60000 ? 1 : rendererRecoveries + 1;
                lastRendererRecovery = now;
                Log.e(FoliaPlaybackService.TAG, String.format(java.util.Locale.ROOT, "WebView 渲染进程退出，crash=%s，恢复次数=%d", detail.didCrash(), rendererRecoveries));
                if (isFinishing() || isDestroyed()) return true;
                runOnUiThread(() -> {
                    if (view.getParent() instanceof ViewGroup) ((ViewGroup) view.getParent()).removeView(view);
                    view.destroy();
                    if (rendererRecoveries <= 2) recreate(); else finish();
                });
                return true;
            }
        });
    }

    /** 仅插件初始化消费一次；普通onResume不重新武装人工启动。 */
    boolean consumeAppLaunch() { return launchPlaybackPolicy.consumeAppLaunch(); }

    /** 已加载界面直接按当前原生偏好决定播放，不通过异步网页消息延后执行。 */
    boolean consumeAppLaunchPlayback(boolean autoResume, boolean hasSource) {
        return launchPlaybackPolicy.consumeAppLaunchPlayback(autoResume, hasSource);
    }

    /** 根返回保留Activity后，仅用户真正点击应用图标才视为重新进入软件。 */
    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (!activityCreated || !isLauncherIntent(intent) || intent.getBooleanExtra(BOOT_LAUNCH_EXTRA, false)) return;
        launchPlaybackPolicy.recordAppLaunch(false, true, false);
        PluginHandle pluginHandle = getBridge() == null ? null : getBridge().getPlugin("FoliaCar");
        if (pluginHandle != null && pluginHandle.getInstance() instanceof FoliaCarPlugin) {
            ((FoliaCarPlugin) pluginHandle.getInstance()).resumeFromLauncher();
        }
    }

    private static boolean isLauncherIntent(Intent intent) {
        return intent != null && Intent.ACTION_MAIN.equals(intent.getAction()) && intent.hasCategory(Intent.CATEGORY_LAUNCHER);
    }

    /** 暂停时记录恢复绘制需求，原音频与计时器生命周期仍交给框架。 */
    @Override public void onPause() {
        activityResumed = false;
        resumeDrawPending = true;
        super.onPause();
    }

    /** 框架已恢复WebView与计时器，此处仅尝试补偿静止页面的显示列表。 */
    @Override public void onResume() {
        super.onResume();
        activityResumed = true;
        requestResumeDraw();
    }

    /** 解锁获得焦点可能晚于onResume，避免在锁屏仍覆盖窗口时消耗唯一绘制请求。 */
    @Override public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) requestResumeDraw();
    }

    /** 不重建页面或伪造输入，只在回到前台且视图可绘制时请求一个硬件绘制帧。 */
    private void requestResumeDraw() {
        if (!resumeDrawPending || !activityResumed || isFinishing() || isDestroyed() || getBridge() == null) return;
        WebView webView = getBridge().getWebView();
        if (webView == null || !webView.isAttachedToWindow() || !webView.hasWindowFocus()) return;
        resumeDrawPending = false;
        webView.postInvalidateOnAnimation();
        Log.i("FoliaResume", String.format(Locale.ROOT, "[WebViewResume] 已请求恢复绘制，hardware=%s", webView.isHardwareAccelerated()));
    }

    /** 先由网页关闭当前浮层或返回本次应用历史；根页面仅退后台，保留正在使用的 WebView。 */
    private void handleSystemBack() {
        if (backNavigationPending || isFinishing() || isDestroyed()) return;
        WebView webView = getBridge() == null ? null : getBridge().getWebView();
        if (webView == null) {
            moveTaskToBack(true);
            return;
        }
        backNavigationPending = true;
        try {
            webView.evaluateJavascript("(function(){try{return typeof window.__foliaCarHandleBack==='function'"
                    + "&&window.__foliaCarHandleBack()===true;}catch(error){console.warn('[AndroidNavigation] 返回处理失败',error);return false;}})()", handled -> {
                backNavigationPending = false;
                if (isFinishing() || isDestroyed()) return;
                if ("true".equals(handled)) Log.i("FoliaNavigation", "网页已消费系统返回");
                else Log.i("FoliaNavigation", String.format(Locale.ROOT, "根页面返回，保留网页并移到后台，moved=%s", moveTaskToBack(true)));
            });
        } catch (RuntimeException exception) {
            backNavigationPending = false;
            Log.w("FoliaNavigation", "网页返回入口不可用，保留任务并移到后台", exception);
            moveTaskToBack(true);
        }
    }

    /** 诊断完全使用原生控件；只在用户点击时复制，不清数据、不自动更新系统组件。 */
    private void showStartupDiagnostics(String reason, boolean canWait) {
        if (startupDiagnosticsShown || isFinishing() || isDestroyed()) return;
        startupDiagnosticsShown = true;
        String version = "unknown";
        try { version = getPackageManager().getPackageInfo(getPackageName(), 0).versionName; }
        catch (android.content.pm.PackageManager.NameNotFoundException exception) { Log.w("FoliaStartup", "读取应用版本失败", exception); }
        String diagnostics = getString(R.string.startup_diagnostics_info, version,
                Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + ")", startupWebViewInfo,
                Build.MANUFACTURER + " " + Build.MODEL, TextUtils.join(", ", Build.SUPPORTED_ABIS));
        Log.w("FoliaStartup", String.format(Locale.ROOT, "启动诊断 sdk=%d webView=%s canWait=%s", Build.VERSION.SDK_INT, startupWebViewInfo, canWait));
        AlertDialog dialog = new AlertDialog.Builder(this).setTitle(R.string.startup_diagnostics_title)
                .setMessage(reason + "\n\n" + diagnostics + "\n\n" + getString(R.string.startup_diagnostics_hint))
                .setNeutralButton(R.string.startup_copy, null).setPositiveButton(R.string.startup_retry, (ignored, which) -> recreate())
                .setNegativeButton(canWait ? R.string.startup_wait : R.string.startup_close, (ignored, which) -> { if (!canWait) finish(); })
                .setCancelable(false).create();
        dialog.setOnShowListener(ignored -> dialog.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener(view -> {
            ClipboardManager clipboard = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
            clipboard.setPrimaryClip(ClipData.newPlainText(getString(R.string.startup_diagnostics_title), reason + "\n" + diagnostics));
            Toast.makeText(this, R.string.startup_copied, Toast.LENGTH_SHORT).show();
            Log.i("FoliaStartup", "用户已复制启动诊断信息");
        }));
        dialog.show();
    }
}
