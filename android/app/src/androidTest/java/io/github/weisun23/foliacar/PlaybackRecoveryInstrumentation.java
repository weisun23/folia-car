package io.github.weisun23.foliacar;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.os.Bundle;
import android.os.IBinder;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.MediaItem;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DataSpec;
import androidx.media3.datasource.cache.CacheSpan;
import androidx.media3.datasource.cache.SimpleCache;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.session.MediaSession;
import com.getcapacitor.JSObject;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.net.ServerSocket;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/** 隔离QA包内执行真实服务回调；不启动页面，不读取正式包会话，也不请求音乐平台。 */
@UnstableApi
public final class PlaybackRecoveryInstrumentation extends Instrumentation {
    private FoliaPlaybackService service;

    @Override public void onCreate(Bundle arguments) { super.onCreate(arguments); start(); }

    @Override public void onStart() {
        Bundle result = new Bundle();
        CountDownLatch connected = new CountDownLatch(1);
        ServiceConnection connection = new ServiceConnection() {
            @Override public void onServiceConnected(ComponentName name, IBinder binder) {
                service = ((FoliaPlaybackService.LocalBinder) binder).service();
                connected.countDown();
            }
            @Override public void onServiceDisconnected(ComponentName name) { service = null; }
        };
        Context context = getTargetContext();
        try {
            require(context.getPackageName().endsWith(".recoveryqa"), "必须使用独立QA包，禁止读取正式包数据");
            context.getSharedPreferences(FoliaPlaybackService.PREFS, Context.MODE_PRIVATE).edit().clear().putBoolean("autoResume", true).commit();
            Intent intent = new Intent(context, FoliaPlaybackService.class).setAction(FoliaPlaybackService.BIND_ACTION);
            require(context.bindService(intent, connection, Context.BIND_AUTO_CREATE), "无法绑定服务");
            require(connected.await(15, TimeUnit.SECONDS), "绑定服务超时");
            checkNativeCacheBypass();
            checkOnMain(() -> {
                try {
                    ExoPlayer player = field("exoPlayer", ExoPlayer.class);
                    Player.Listener listener = field("playerListener", Player.Listener.class);
                    player.setPlayWhenReady(true);
                    // 页面缺席时直接在真实监听边界注入错误，能观察错误路径导致的USER_REQUEST暂停回调。
                    listener.onPlayerError(new PlaybackException("synthetic", null, PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED));
                    require(player.getPlayWhenReady(), "错误路径清除了Media3播放意图");
                    require(context.getSharedPreferences(FoliaPlaybackService.PREFS, Context.MODE_PRIVATE).getBoolean("wasPlaying", false), "错误被持久化为用户暂停");
                    final JSObject[] remounted = new JSObject[1];
                    FoliaPlaybackService.Listener page = new FoliaPlaybackService.Listener() {
                        @Override public void onState(JSObject state) { remounted[0] = state; }
                        @Override public void onAction(String action) {}
                    };
                    service.addListener(page);
                    service.removeListener(page);
                    require(remounted[0].optBoolean("resumeEligible"), "重建页面无法接管错误前播放意图");
                    service.pause();
                    listener.onPlayerError(new PlaybackException("synthetic-after-pause", null, PlaybackException.ERROR_CODE_DECODING_FAILED));
                    require(!player.getPlayWhenReady() && !service.state().optBoolean("resumeEligible"), "后发用户暂停被错误恢复覆盖");
                    player.setPlayWhenReady(true);
                    field("mediaSession", MediaSession.class).getPlayer().setPlayWhenReady(false);
                    listener.onPlayerError(new PlaybackException("synthetic-controller-pause", null, PlaybackException.ERROR_CODE_DECODING_FAILED));
                    require(!player.getPlayWhenReady() && !service.state().optBoolean("resumeEligible"), "媒体控制器暂停被错误恢复覆盖");
                    for (int reason : new int[]{Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_FOCUS_LOSS, Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_BECOMING_NOISY}) {
                        player.setPlayWhenReady(true);
                        player.setPlayWhenReady(false);
                        listener.onPlayWhenReadyChanged(false, reason);
                        listener.onPlayerError(new PlaybackException("synthetic-system-pause", null, PlaybackException.ERROR_CODE_DECODING_FAILED));
                        require(!player.getPlayWhenReady() && !service.state().optBoolean("resumeEligible"), "系统暂停后自动抢回播放");
                    }
                } catch (ReflectiveOperationException exception) { throw new AssertionError(exception); }
            });
            result.putString("stream", "PASS: native cache read bypass, error persistence, page reattach, explicit pause, controller pause, focus loss, noisy\n");
            finish(Activity.RESULT_OK, result);
        } catch (Throwable failure) {
            StringWriter trace = new StringWriter();
            failure.printStackTrace(new PrintWriter(trace));
            result.putString("stream", "FAIL: " + trace + "\n");
            finish(Activity.RESULT_CANCELED, result);
        } finally {
            if (service != null) runOnMainSync(() -> service.pause());
            try { context.unbindService(connection); } catch (IllegalArgumentException ignored) {}
            context.stopService(new Intent(context, FoliaPlaybackService.class));
        }
    }

    private <T> T field(String name, Class<T> type) throws ReflectiveOperationException {
        Field field = FoliaPlaybackService.class.getDeclaredField(name);
        field.setAccessible(true);
        return type.cast(field.get(service));
    }

    private void checkOnMain(Runnable check) {
        Throwable[] failure = new Throwable[1];
        runOnMainSync(() -> { try { check.run(); } catch (Throwable exception) { failure[0] = exception; } });
        if (failure[0] != null) throw new AssertionError(failure[0]);
    }

    /** 用真实Media3缓存文件验证禁写仍读、禁读实际走上游；上游仅为本机未监听端口。 */
    private void checkNativeCacheBypass() throws Exception {
        SimpleCache cache = field("simpleCache", SimpleCache.class);
        String key = "synthetic-recovery:" + System.nanoTime() + ":high";
        CacheSpan hole = cache.startReadWrite(key, 0, 4);
        try {
            File file = cache.startFile(key, 0, 4);
            try (FileOutputStream output = new FileOutputStream(file)) { output.write(new byte[]{1, 2, 3, 4}); }
            cache.commitFile(file, 4);
        } finally { cache.releaseHoleSpan(hole); }
        int port;
        try (ServerSocket socket = new ServerSocket(0)) { port = socket.getLocalPort(); }
        String source = "http://127.0.0.1:" + port + "/synthetic.mp3";
        for (boolean allowRead : new boolean[]{true, false}) {
            JSObject context = new JSObject();
            context.put("cacheKey", key);
            context.put("cacheEnabled", false);
            context.put("cacheReadEnabled", allowRead);
            JSObject request = new JSObject();
            request.put("source", source);
            request.put("context", context);
            Method itemMethod = FoliaPlaybackService.class.getDeclaredMethod("item", JSObject.class, long.class);
            itemMethod.setAccessible(true);
            MediaItem item = (MediaItem) itemMethod.invoke(service, request, 1L);
            Method factoryMethod = FoliaPlaybackService.class.getDeclaredMethod("sourceFactory", MediaItem.class);
            factoryMethod.setAccessible(true);
            DefaultMediaSourceFactory mediaFactory = (DefaultMediaSourceFactory) factoryMethod.invoke(service, item);
            Field dataFactoryField = DefaultMediaSourceFactory.class.getDeclaredField("dataSourceFactory");
            dataFactoryField.setAccessible(true);
            DataSource dataSource = ((DataSource.Factory) dataFactoryField.get(mediaFactory)).createDataSource();
            try {
                dataSource.open(new DataSpec.Builder().setUri(source).setKey(key).setLength(4).build());
                byte[] bytes = new byte[4];
                require(allowRead && dataSource.read(bytes, 0, 4) == 4 && bytes[0] == 1, "禁读后仍返回旧缓存字节");
            } catch (IOException failure) {
                require(!allowRead, "禁写工厂未能读取合成缓存");
                // 禁读路径应访问无监听的回环端口并失败，不能回退至磁盘坏字节。
            } finally { dataSource.close(); }
        }
        require(cache.isCached(key, 0, 4), "一次禁读不应清空其他或当前缓存");
        cache.removeResource(key);
    }

    private static void require(boolean condition, String message) { if (!condition) throw new AssertionError(message); }
}
