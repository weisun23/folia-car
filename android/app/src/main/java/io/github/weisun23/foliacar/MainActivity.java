package io.github.weisun23.foliacar;

import com.getcapacitor.BridgeActivity;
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

/** 安装车机桥并使用实际系统边距，保持旋转、分屏与车机系统栏可用。 */
@OptIn(markerClass = UnstableApi.class)
public class MainActivity extends BridgeActivity {
    private static long lastRendererRecovery;
    private static int rendererRecoveries;

    @Override public void onCreate(Bundle savedInstanceState) {
        registerPlugin(FoliaCarPlugin.class);
        super.onCreate(savedInstanceState);
        View content = findViewById(android.R.id.content);
        ViewCompat.setOnApplyWindowInsetsListener(content, (view, windowInsets) -> {
            Insets insets = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            view.setPadding(insets.left, insets.top, insets.right, insets.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        ViewCompat.requestApplyInsets(content);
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
}
