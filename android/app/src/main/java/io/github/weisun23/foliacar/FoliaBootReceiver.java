package io.github.weisun23.foliacar;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.util.Log;
import java.util.Locale;
import androidx.annotation.OptIn;
import androidx.media3.common.util.UnstableApi;

/** 只在系统允许时轻量恢复，不长期保活，不在开机时覆盖导航界面。 */
@OptIn(markerClass = UnstableApi.class)
public class FoliaBootReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        String action = intent == null ? "" : intent.getAction();
        if (!Intent.ACTION_BOOT_COMPLETED.equals(action) && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) return;
        SharedPreferences preferences = context.getSharedPreferences(FoliaPlaybackService.PREFS, Context.MODE_PRIVATE);
        if (!preferences.getBoolean("autoStart", false)) return;
        boolean resume = PlaybackPolicy.canBootPlayback(Build.VERSION.SDK_INT,
                preferences.getBoolean("autoResume", false), preferences.getBoolean("wasPlaying", false));
        if (preferences.getBoolean("showOnStart", false) && Build.VERSION.SDK_INT < 29) {
            Intent launcher = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
            if (launcher != null) {
                try { context.startActivity(launcher.putExtra(MainActivity.BOOT_LAUNCH_EXTRA, true).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); }
                catch (RuntimeException exception) { Log.w(FoliaPlaybackService.TAG, "系统拒绝开机显示界面"); }
            }
        }
        // Android 15 明确禁止开机广播启动媒体前台服务；此前也只在上次确实播放且允许续播时启动。
        if (!resume || preferences.getString("playback", "").isEmpty()) {
            String status = Build.VERSION.SDK_INT >= 35 ? "系统限制开机后台播放，请通过应用或系统媒体入口恢复"
                    : "已保留上次播放状态，自动续播未启用或上次已暂停";
            preferences.edit().putString("bootStatus", status).apply();
            Log.i(FoliaPlaybackService.TAG, String.format(Locale.ROOT, "开机未自动续播 sdk=%d enabled=%s", Build.VERSION.SDK_INT, resume));
            return;
        }
        try {
            Intent service = new Intent(context, FoliaPlaybackService.class).setAction(FoliaPlaybackService.BOOT_ACTION);
            if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(service); else context.startService(service);
            preferences.edit().putString("bootStatus", "已恢复必要的播放状态").apply();
            // Android 10+ 不把 showOnStart 开关当作系统授予的后台启动 Activity 权限。
            Log.i(FoliaPlaybackService.TAG, "开机恢复请求已交给系统服务");
        } catch (RuntimeException exception) {
            preferences.edit().putString("bootStatus", "系统拒绝开机恢复，请打开应用继续").apply();
            Log.w(FoliaPlaybackService.TAG, String.format(Locale.ROOT, "开机恢复被拒绝 type=%s", exception.getClass().getSimpleName()));
        }
    }
}
