package io.github.weisun23.foliacar;

import android.app.PendingIntent;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Binder;
import android.os.Bundle;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.provider.DocumentsContract;
import android.util.Base64;
import android.util.Log;
import androidx.annotation.Nullable;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.ForwardingPlayer;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.database.StandaloneDatabaseProvider;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DataSourceException;
import androidx.media3.datasource.DataSpec;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.datasource.HttpDataSource;
import androidx.media3.datasource.TransferListener;
import androidx.media3.datasource.cache.CacheDataSource;
import androidx.media3.datasource.cache.ContentMetadata;
import androidx.media3.datasource.cache.SimpleCache;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaSessionService;
import com.getcapacitor.JSObject;
import com.google.common.util.concurrent.Futures;
import com.google.common.util.concurrent.ListenableFuture;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CopyOnWriteArraySet;

/** 将声音、媒体会话、缓存和恢复状态放在独立服务中，页面重建仅重新绑定。 */
@UnstableApi
public class FoliaPlaybackService extends MediaSessionService {
    static final String TAG = "FoliaPlayback";
    static final String PREFS = "folia_car_native";
    static final String BIND_ACTION = "io.github.weisun23.foliacar.BIND";
    static final String BOOT_ACTION = "io.github.weisun23.foliacar.RESTORE";
    static final long CACHE_LIMIT = 1024L * 1024 * 1024;
    /** 同进程服务重建也保持单调，Web 可拒绝迟到的暂停前事件。 */
    private static long stateSequence;
    private final LocalBinder localBinder = new LocalBinder();
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final PlaybackPolicy playbackPolicy = new PlaybackPolicy();
    private final CopyOnWriteArraySet<Listener> listeners = new CopyOnWriteArraySet<>();
    private ExoPlayer exoPlayer;
    private Player.Listener playerListener;
    private DefaultMediaSourceFactory cachedMediaSourceFactory;
    private DefaultMediaSourceFactory readOnlyMediaSourceFactory;
    private DefaultMediaSourceFactory uncachedMediaSourceFactory;
    private MediaSession mediaSession;
    private SimpleCache simpleCache;
    private ProtectedAudioCacheEvictor audioCacheEvictor;
    private SharedPreferences preferences;
    private String deckId = "main";
    private String error;
    /** 只记录状态变化原因，定时快照不重复写诊断日志。 */
    private int playWhenReadyChangeReason = -1;
    private float volume = 1f;
    private boolean muted;
    private boolean restoring;
    private long lastPersist;
    private final Runnable ticker = new Runnable() {
        @Override public void run() {
            publish();
            if (System.currentTimeMillis() - lastPersist > 5000) persist();
            handler.postDelayed(this, 500);
        }
    };

    /** 插件监听器不持有 Activity，销毁时由插件显式注销。 */
    interface Listener { void onState(JSObject state); void onAction(String action); }

    /** 仅供本应用插件绑定；外部媒体控制仍使用标准 MediaSession Binder。 */
    final class LocalBinder extends Binder { FoliaPlaybackService service() { return FoliaPlaybackService.this; } }

    /** 必须在 CacheDataSource 前识别断流，否则它会把提前到达的 EOF 写成整首歌的实际长度。 */
    static final class CheckedHttpSource implements DataSource {
        private final HttpDataSource upstream;
        /** 只跟踪本次 open 的范围，切歌、拖动或取消读取时不校验剩余字节。 */
        private long remaining;

        CheckedHttpSource(HttpDataSource upstream) { this.upstream = upstream; }

        @Override public long open(DataSpec request) throws IOException {
            remaining = upstream.open(request);
            return remaining;
        }

        @Override public int read(byte[] buffer, int offset, int length) throws IOException {
            int count = upstream.read(buffer, offset, length);
            // 仅在定位恰好落在文件末尾时，Media3 才允许 416 成功打开并直接返回 EOF。
            if (count == C.RESULT_END_OF_INPUT && remaining > 0 && upstream.getResponseCode() != 416) {
                throw new DataSourceException(String.format(Locale.ROOT, "音频响应提前结束 remainingBytes=%d", remaining),
                        PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED);
            }
            if (count > 0 && remaining != C.LENGTH_UNSET) remaining -= count;
            return count;
        }

        @Override public void addTransferListener(TransferListener listener) { upstream.addTransferListener(listener); }
        @Override public Uri getUri() { return upstream.getUri(); }
        @Override public Map<String, List<String>> getResponseHeaders() { return upstream.getResponseHeaders(); }
        @Override public void close() throws IOException { upstream.close(); }
    }

    @Override public void onCreate() {
        super.onCreate();
        preferences = getSharedPreferences(PREFS, MODE_PRIVATE);
        audioCacheEvictor = new ProtectedAudioCacheEvictor(CACHE_LIMIT - AudioFiles.LIMIT);
        simpleCache = new SimpleCache(new File(getCacheDir(), "audio"), audioCacheEvictor, new StandaloneDatabaseProvider(this));
        DefaultHttpDataSource.Factory http = new DefaultHttpDataSource.Factory()
                .setUserAgent("FoliaCar/1.0").setAllowCrossProtocolRedirects(true);
        DataSource.Factory network = () -> new CheckedHttpSource(http.createDataSource());
        CacheDataSource.Factory networkCache = new CacheDataSource.Factory().setCache(simpleCache)
                .setCacheWriteDataSinkFactory(() -> audioCacheEvictor.createDataSink(simpleCache))
                .setUpstreamDataSourceFactory(network).setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR);
        CacheDataSource.Factory readOnlyCache = new CacheDataSource.Factory().setCache(simpleCache)
                .setUpstreamDataSourceFactory(network).setCacheWriteDataSinkFactory(null)
                .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR);
        // DefaultDataSource 将 content/file 直接分发给本地读取器，只有网络请求经过缓存。
        DefaultDataSource.Factory sources = new DefaultDataSource.Factory(this, networkCache);
        cachedMediaSourceFactory = new DefaultMediaSourceFactory(sources);
        readOnlyMediaSourceFactory = new DefaultMediaSourceFactory(new DefaultDataSource.Factory(this, readOnlyCache));
        // 故障恢复禁读必须完全不经过CacheDataSource；禁写工厂仍会命中旧缓存。
        uncachedMediaSourceFactory = new DefaultMediaSourceFactory(new DefaultDataSource.Factory(this, network));
        exoPlayer = new ExoPlayer.Builder(this).setMediaSourceFactory(cachedMediaSourceFactory).build();
        exoPlayer.setAudioAttributes(new AudioAttributes.Builder().setUsage(C.USAGE_MEDIA)
                .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(), true);
        exoPlayer.setHandleAudioBecomingNoisy(true);
        attachPlayerListener(0);
        ForwardingPlayer sessionPlayer = new ForwardingPlayer(exoPlayer) {
            @Override public void play() { FoliaPlaybackService.this.play(); action("play"); }
            @Override public void pause() { FoliaPlaybackService.this.pause("controller"); action("pause"); }
            @Override public void setPlayWhenReady(boolean value) {
                if (!value) Log.i(TAG, "暂停原生播放 origin=controller command=setPlayWhenReady");
                super.setPlayWhenReady(value);
            }
            @Override public void stop() { FoliaPlaybackService.this.stop(); action("pause"); }
            @Override public void seekToNext() { nextFromController(); }
            @Override public void seekToNextMediaItem() { nextFromController(); }
            @Override public void seekToPrevious() { action("previoustrack"); }
            @Override public void seekToPreviousMediaItem() { action("previoustrack"); }
            @Override public boolean isCommandAvailable(int command) {
                return command == Player.COMMAND_SEEK_TO_NEXT || command == Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM ||
                        command == Player.COMMAND_SEEK_TO_PREVIOUS || command == Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM ||
                        super.isCommandAvailable(command);
            }
            @Override public Player.Commands getAvailableCommands() {
                return super.getAvailableCommands().buildUpon().add(Player.COMMAND_SEEK_TO_NEXT)
                        .add(Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM).add(Player.COMMAND_SEEK_TO_PREVIOUS)
                        .add(Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM).build();
            }
        };
        MediaSession.Builder sessionBuilder = new MediaSession.Builder(this, sessionPlayer).setCallback(new MediaSession.Callback() {
            @Override public MediaSession.ConnectionResult onConnect(MediaSession session, MediaSession.ControllerInfo controller) {
                Player.Commands commands = MediaSession.ConnectionResult.DEFAULT_PLAYER_COMMANDS.buildUpon()
                        .remove(Player.COMMAND_SET_MEDIA_ITEM).remove(Player.COMMAND_CHANGE_MEDIA_ITEMS).build();
                return MediaSession.ConnectionResult.accept(MediaSession.ConnectionResult.DEFAULT_SESSION_COMMANDS, commands);
            }
            @Override public ListenableFuture<MediaSession.MediaItemsWithStartPosition> onPlaybackResumption(
                    MediaSession session, MediaSession.ControllerInfo controller) {
                java.util.ArrayList<MediaItem> items = new java.util.ArrayList<>();
                for (int i = 0; i < exoPlayer.getMediaItemCount(); i++) items.add(exoPlayer.getMediaItemAt(i));
                if (items.isEmpty()) return Futures.immediateFailedFuture(new IllegalStateException("没有可恢复的歌曲，请先打开应用"));
                return Futures.immediateFuture(new MediaSession.MediaItemsWithStartPosition(items,
                        exoPlayer.getCurrentMediaItemIndex(), exoPlayer.getCurrentPosition()));
            }
        });
        Intent launcher = getPackageManager().getLaunchIntentForPackage(getPackageName());
        if (launcher != null) sessionBuilder.setSessionActivity(PendingIntent.getActivity(this, 0, launcher,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        mediaSession = sessionBuilder.build();
        // 插件使用本地 Binder，因此不能等外部 MediaController 连接后才让服务管理会话。
        addSession(mediaSession);
        setListener(new MediaSessionService.Listener() {
            @Override public void onForegroundServiceStartNotAllowedException() {
                pause();
                error = "系统不允许在后台启动播放，请打开应用后重试";
                preferences.edit().putString("bootStatus", error).apply();
                publish();
                Log.w(TAG, "系统拒绝启动媒体前台服务，已保持暂停");
            }
        });
        restore();
        handler.post(ticker);
        Log.i(TAG, "原生播放服务已创建");
    }

    @Override public IBinder onBind(Intent intent) {
        if (intent != null && BIND_ACTION.equals(intent.getAction())) return localBinder;
        return super.onBind(intent);
    }

    @Override public MediaSession onGetSession(MediaSession.ControllerInfo controllerInfo) { return mediaSession; }

    /** 兑现系统前台启动期限，媒体键的具体播放意图仍由 Media3 决定。 */
    @Override public int onStartCommand(@Nullable Intent intent, int flags, int startId) {
        boolean fromBoot = intent != null && BOOT_ACTION.equals(intent.getAction());
        boolean fromMediaButton = intent != null && Intent.ACTION_MEDIA_BUTTON.equals(intent.getAction());
        if ((fromBoot || fromMediaButton) && Build.VERSION.SDK_INT >= 26 && !isPlaybackOngoing()) {
            NotificationManager manager = getSystemService(NotificationManager.class);
            String channel = "folia_car_restore";
            manager.createNotificationChannel(new NotificationChannel(channel, "Folia 播放恢复", NotificationManager.IMPORTANCE_LOW));
            Notification notification = new Notification.Builder(this, channel).setSmallIcon(android.R.drawable.ic_media_play)
                    .setContentTitle("Folia").setContentText(fromBoot ? "正在恢复播放" : "正在处理媒体控制")
                    .setCategory(Notification.CATEGORY_TRANSPORT).build();
            // 系统保存的媒体键 PendingIntent 会直接前台启动服务；暂停键或无曲目时 Media3 不会启动通知。
            // 先兑现启动期限，不能只 stopSelf：服务仍被页面绑定时，系统的前台启动计时不会因此取消。
            // Media3 的媒体通知使用1001，独立1002避免移除暂停时保留的媒体通知。
            // 媒体键使用独立临时 ID，移除时不覆盖 Media3 默认 1001 上保留的暂停通知。
            try { startForeground(fromBoot ? 1001 : 1002, notification); }
            catch (RuntimeException exception) {
                pause();
                error = fromBoot ? "系统拒绝后台播放恢复，请打开应用继续" : "系统拒绝后台媒体控制，请打开应用继续";
                if (fromBoot) preferences.edit().putString("bootStatus", error).apply();
                publish();
                stopSelf();
                Log.w(TAG, String.format(Locale.ROOT, "启动媒体通知失败 action=%s type=%s",
                        intent.getAction(), exception.getClass().getSimpleName()), exception);
                return START_NOT_STICKY;
            }
            if (fromMediaButton) {
                // 启动确认后立即移除临时通知，实际媒体键及播放通知仍全部交给 Media3，不改变播放意图。
                stopForeground(STOP_FOREGROUND_REMOVE);
                Log.i(TAG, String.format(Locale.ROOT, "已完成媒体键前台启动确认 startId=%d", startId));
            }
        }
        int result = super.onStartCommand(intent, flags, startId);
        if (fromBoot) {
            Log.i(TAG, "收到恢复请求，沿用已恢复状态");
            if (!exoPlayer.getPlayWhenReady()) { stopForeground(STOP_FOREGROUND_REMOVE); stopSelf(); }
        }
        return result;
    }

    void addListener(Listener listener) { listeners.add(listener); listener.onState(state()); }
    void removeListener(Listener listener) { listeners.remove(listener); }

    /** 由插件在播放器所属主线程读取，不为请求校验递增播放事件序号。 */
    String currentRequestId() {
        MediaItem item = exoPlayer.getCurrentMediaItem();
        Bundle extras = item == null ? null : item.mediaMetadata.extras;
        return extras == null ? "" : extras.getString("requestId", "");
    }

    void load(JSObject data) {
        String source = data.optString("source", "");
        Uri uri = Uri.parse(source);
        String scheme = uri.getScheme();
        if (!("https".equals(scheme) || "http".equals(scheme) || "content".equals(scheme) || "file".equals(scheme))) {
            throw new IllegalArgumentException("不支持的音频 URI");
        }
        validateLocalUri(uri);
        deckId = data.optString("deckId", "main");
        MediaItem current = exoPlayer.getCurrentMediaItem();
        long generation = playbackPolicy.beginLoad();
        attachPlayerListener(generation);
        MediaItem replacement = item(data, generation);
        protectCacheItems(current, replacement);
        boolean sameSource = current != null && current.localConfiguration != null && uri.equals(current.localConfiguration.uri);
        error = null;
        boolean sameCacheMode = current != null && cacheEnabled(current) == cacheEnabled(replacement)
                && cacheReadEnabled(current) == cacheReadEnabled(replacement)
                && current.localConfiguration != null && java.util.Objects.equals(current.localConfiguration.customCacheKey,
                replacement.localConfiguration == null ? null : replacement.localConfiguration.customCacheKey);
        if (sameSource && sameCacheMode) {
            exoPlayer.replaceMediaItem(exoPlayer.getCurrentMediaItemIndex(), replacement);
            if (data.optBoolean("seekExplicit", false)) seek(data.optDouble("position", 0));
        } else {
            long start = sameSource && !data.optBoolean("seekExplicit", false) ? exoPlayer.getCurrentPosition()
                    : milliseconds(data.optDouble("position", 0));
            exoPlayer.setMediaSource(sourceFactory(replacement).createMediaSource(replacement), start);
        }
        // 新的 load 废弃旧的预备项；重新 setNext 后才允许自动切入。
        int index = exoPlayer.getCurrentMediaItemIndex();
        if (exoPlayer.getMediaItemCount() > index + 1) exoPlayer.removeMediaItems(index + 1, exoPlayer.getMediaItemCount());
        if (index > 0) exoPlayer.removeMediaItems(0, index);
        updateActiveCacheKeys();
        setLoop(data.optBoolean("loop", false));
        exoPlayer.prepare();
        if (data.optBoolean("playWhenReady", false)) play(); else pause("load");
        Log.i(TAG, String.format(Locale.ROOT, "加载音频 generation=%d local=%s reuse=%s cacheRead=%s", generation, isLocal(),
                sameSource && sameCacheMode, cacheReadEnabled(replacement)));
        persist();
        publish();
    }

    void setNext(JSObject data) {
        if (data.optString("source", "").isEmpty()) {
            playbackPolicy.clearNext();
            int index = exoPlayer.getCurrentMediaItemIndex();
            if (index >= 0 && exoPlayer.getMediaItemCount() > index + 1) {
                exoPlayer.removeMediaItems(index + 1, exoPlayer.getMediaItemCount());
            }
            updateActiveCacheKeys();
            persist();
            Log.i(TAG, "已清空下一首预备项");
            return;
        }
        if (exoPlayer.getCurrentMediaItem() == null) throw new IllegalStateException("请先加载当前曲目");
        Uri uri = Uri.parse(data.optString("source", ""));
        String scheme = uri.getScheme();
        if (!("http".equals(scheme) || "https".equals(scheme) || "content".equals(scheme) || "file".equals(scheme))) {
            throw new IllegalArgumentException("下一首 URI 无效");
        }
        validateLocalUri(uri);
        int index = exoPlayer.getCurrentMediaItemIndex();
        if (index > 0) exoPlayer.removeMediaItems(0, index);
        if (exoPlayer.getMediaItemCount() > 1) exoPlayer.removeMediaItems(1, exoPlayer.getMediaItemCount());
        MediaItem next = item(data, playbackPolicy.queueNext());
        protectCacheItems(exoPlayer.getCurrentMediaItem(), next);
        exoPlayer.addMediaSource(sourceFactory(next).createMediaSource(next));
        persist();
        Log.i(TAG, "已更新下一首预备项");
    }

    void play() {
        playbackPolicy.userPlay();
        error = null;
        long position = exoPlayer.getCurrentPosition();
        long start = PlaybackPolicy.playPosition(exoPlayer.getPlaybackState() == Player.STATE_ENDED, position);
        if (start != position || exoPlayer.getPlaybackState() == Player.STATE_ENDED) exoPlayer.seekTo(start);
        if (exoPlayer.getPlaybackState() == Player.STATE_IDLE) exoPlayer.prepare();
        exoPlayer.play();
        persist();
    }

    void pause() { pause("bridge"); }

    /** 暂停入口只记录固定来源，不记录曲目地址或控制器身份。 */
    private void pause(String origin) {
        playbackPolicy.userPause();
        exoPlayer.pause();
        persist();
        publish();
        Log.i(TAG, String.format(Locale.ROOT, "暂停原生播放 origin=%s state=%d", origin, exoPlayer.getPlaybackState()));
    }
    void stop() {
        playbackPolicy.userStop();
        // ExoPlayer.stop 保留 playWhenReady，必须先明确暂停并落盘，避免服务重建把停止当作待续播。
        exoPlayer.setPlayWhenReady(false);
        persist();
        exoPlayer.stop();
        publish();
        Log.i(TAG, "用户已停止原生播放，自动续播意图已清除");
    }
    void seek(double position) { exoPlayer.seekTo(milliseconds(position)); persist(); publish(); }
    void setVolume(double value, boolean isMuted) {
        volume = (float) Math.max(0, Math.min(1, Double.isFinite(value) ? value : 1));
        muted = isMuted;
        exoPlayer.setVolume(muted ? 0 : volume);
    }
    void setLoop(boolean loop) { exoPlayer.setRepeatMode(loop ? Player.REPEAT_MODE_ONE : Player.REPEAT_MODE_OFF); }

    void setMetadata(JSObject data) {
        MediaItem current = exoPlayer.getCurrentMediaItem();
        if (current != null) exoPlayer.replaceMediaItem(exoPlayer.getCurrentMediaItemIndex(),
                current.buildUpon().setMediaMetadata(metadata(data, current.mediaMetadata.extras)).build());
        persist();
    }

    JSObject state() {
        JSObject result = new JSObject();
        result.put("stateSequence", ++stateSequence);
        MediaItem current = exoPlayer.getCurrentMediaItem();
        Bundle extras = current == null ? null : current.mediaMetadata.extras;
        result.put("deckId", deckId);
        result.put("requestId", extras == null ? "" : extras.getString("requestId", ""));
        result.put("source", current == null || current.localConfiguration == null ? "" : current.localConfiguration.uri.toString());
        result.put("position", exoPlayer.getCurrentPosition() / 1000d);
        result.put("duration", Math.max(0, exoPlayer.getDuration()) / 1000d);
        result.put("buffered", exoPlayer.getBufferedPosition() / 1000d);
        result.put("playing", exoPlayer.isPlaying());
        result.put("playWhenReady", exoPlayer.getPlayWhenReady());
        result.put("playbackState", exoPlayer.getPlaybackState());
        result.put("suppressionReason", exoPlayer.getPlaybackSuppressionReason());
        result.put("playWhenReadyChangeReason", playWhenReadyChangeReason);
        result.put("buffering", exoPlayer.getPlaybackState() == Player.STATE_BUFFERING);
        result.put("resumeEligible", playbackPolicy.resumeEligible(preferences.getBoolean("autoResume", false),
                exoPlayer.getPlayWhenReady() || exoPlayer.isPlaying()));
        result.put("ended", exoPlayer.getPlaybackState() == Player.STATE_ENDED);
        result.put("error", error == null ? JSONObject.NULL : error);
        if (extras != null && extras.containsKey("context")) {
            try { result.put("context", new JSObject(extras.getString("context", "{}"))); }
            catch (JSONException exception) { Log.w(TAG, "已保存的曲目信息无法解析"); }
        }
        return result;
    }

    JSObject cacheInfo() {
        JSObject result = new JSObject();
        result.put("bytes", simpleCache.getCacheSpace() + bridgeBytes());
        result.put("limitBytes", CACHE_LIMIT);
        return result;
    }

    private Set<String> playbackCacheKeys() {
        // 当前与预备项均可能被读取；保留整项而非释放缓存实例，避免破坏进行中的 DataSource。
        Set<String> protectedKeys = new HashSet<>();
        for (int i = 0; i < exoPlayer.getMediaItemCount(); i++) {
            MediaItem item = exoPlayer.getMediaItemAt(i);
            if (item.localConfiguration != null) protectedKeys.add(item.localConfiguration.customCacheKey == null
                    ? item.localConfiguration.uri.toString() : item.localConfiguration.customCacheKey);
        }
        return protectedKeys;
    }

    /** 按平台返回已落盘的在线音频字节数，转存区的随机文件名没有可靠的平台信息。 */
    JSObject providerCacheUsage() {
        JSObject result = new JSObject();
        audioCacheEvictor.providerBytes(simpleCache).forEach((id, bytes) -> result.put(id, bytes.longValue()));
        return result;
    }

    /** 视频后端也可能预备了网络歌曲；同一次操作取出活动键供网页保护对应的封面和歌词。 */
    JSObject clearProviderCache(String providerId, JSONObject videoContext, JSONObject preparedContext) {
        Set<String> keys = playbackCacheKeys();
        if (videoContext != null) keys.add(videoContext.optString("cacheKey", ""));
        if (preparedContext != null) keys.add(preparedContext.optString("cacheKey", ""));
        Set<String> protectedSongs = new HashSet<>();
        for (String key : keys) {
            String song = ProtectedAudioCacheEvictor.providerSongKey(key, providerId);
            if (song != null) protectedSongs.add(song);
        }
        Set<String> removed = audioCacheEvictor.clearProvider(simpleCache, providerId, protectedSongs);
        SharedPreferences.Editor editor = preferences.edit();
        for (String key : removed) editor.remove("cacheSource:" + key);
        editor.apply();
        Log.i(TAG, String.format(Locale.ROOT, "清理平台音频缓存 provider=%s removed=%d protected=%d",
                providerId, removed.size(), protectedSongs.size()));
        JSObject result = new JSObject();
        result.put("protectedSongs", new JSONArray(protectedSongs));
        return result;
    }

    JSObject clearCache() throws Exception {
        Set<String> protectedKeys = playbackCacheKeys();
        for (String key : simpleCache.getKeys()) if (!protectedKeys.contains(key)) simpleCache.removeResource(key);
        File[] bridgeFiles = bridgeRoot().listFiles();
        if (bridgeFiles != null) for (File file : bridgeFiles) {
            if (!isActiveFile(file) && !file.delete()) throw new java.io.IOException("无法清理转存的音频文件");
        }
        Log.i(TAG, String.format(Locale.ROOT, "清理音频缓存 protectedItems=%d remainingBytes=%d", protectedKeys.size(), simpleCache.getCacheSpace()));
        return cacheInfo();
    }

    private void nextFromController() {
        if (exoPlayer.hasNextMediaItem()) exoPlayer.seekToNextMediaItem(); else action("nexttrack");
    }

    private void attachPlayerListener(long generation) {
        if (playerListener != null) exoPlayer.removeListener(playerListener);
        // 捕获 load 会话而非只读当前 item：迟到的旧错误不能被贴上新 requestId。
        playerListener = new Player.Listener() {
            @Override public void onEvents(Player player, Player.Events events) {
                if (!playbackPolicy.isSession(generation) || !currentEvent()) return;
                publish();
                persist();
            }
            @Override public void onPlayerError(PlaybackException exception) {
                if (!playbackPolicy.isSession(generation) || !currentEvent()) return;
                Integer httpStatus = httpStatus(exception);
                error = String.format(Locale.ROOT, "%s: %s%s", exception.getErrorCodeName(), httpStatus == null ? "" : "HTTP " + httpStatus + ": ",
                        isLocal() ? "本地文件不可访问，请检查 U 盘连接和目录授权" : "音频读取失败，请检查网络或重新获取播放地址");
                // Media3错误转入IDLE时保留playWhenReady；错误不能冒充用户暂停，否则页面重建会丢失续播意图。
                // 此处不重试、不重新申请焦点；显式Pause、永久focus loss和noisy仍由各自入口撤销意图。
                Log.e(TAG, String.format(Locale.ROOT, "播放失败 code=%d httpStatus=%s local=%s state=%d playWhenReady=%s suppression=%d wantsPlayback=%s",
                        exception.errorCode, httpStatus, isLocal(), exoPlayer.getPlaybackState(), exoPlayer.getPlayWhenReady(),
                        exoPlayer.getPlaybackSuppressionReason(), playbackPolicy.wantsPlayback()));
                publish();
                persist();
            }
            @Override public void onPlayWhenReadyChanged(boolean playWhenReady, int reason) {
                if (!playbackPolicy.isSession(generation)) return;
                playWhenReadyChangeReason = reason;
                Log.i(TAG, String.format(Locale.ROOT, "播放意图变化 playWhenReady=%s reason=%d state=%d suppression=%d",
                        playWhenReady, reason, exoPlayer.getPlaybackState(), exoPlayer.getPlaybackSuppressionReason()));
                if (reason == Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST && !restoring) {
                    if (playWhenReady) playbackPolicy.userPlay(); else playbackPolicy.userPause();
                }
                if (reason == Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_FOCUS_LOSS ||
                        reason == Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_BECOMING_NOISY) {
                    playbackPolicy.userPause();
                    Log.i(TAG, String.format(Locale.ROOT, "系统中断播放 reason=%d", reason));
                }
                persist();
            }
            @Override public void onMediaItemTransition(@Nullable MediaItem mediaItem, int reason) {
                if (!playbackPolicy.isSession(generation) || !currentEvent()) return;
                if (mediaItem != null) playbackPolicy.promote(Long.parseLong(mediaItem.mediaId));
                updateActiveCacheKeys();
                if (reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO || reason == Player.MEDIA_ITEM_TRANSITION_REASON_SEEK) {
                    publish();
                    action("nexttrack");
                }
            }
            @Override public void onPlaybackStateChanged(int state) {
                if (!playbackPolicy.isSession(generation) || !currentEvent()) return;
                Log.i(TAG, String.format(Locale.ROOT, "播放状态变化 state=%d playWhenReady=%s suppression=%d",
                        state, exoPlayer.getPlayWhenReady(), exoPlayer.getPlaybackSuppressionReason()));
                if (state == Player.STATE_ENDED) {
                    playbackPolicy.userPause();
                    // 未预备下一首时只发布 ended，Web 的既有 ended 处理负责推进一次队列。
                }
            }
            @Override public void onPlaybackSuppressionReasonChanged(int reason) {
                if (!playbackPolicy.isSession(generation) || !currentEvent()) return;
                Log.i(TAG, String.format(Locale.ROOT, "播放抑制变化 reason=%d playWhenReady=%s state=%d",
                        reason, exoPlayer.getPlayWhenReady(), exoPlayer.getPlaybackState()));
            }
        };
        exoPlayer.addListener(playerListener);
    }

    /** 只从异常链提取HTTP状态码，避免把带签名URL、响应体或请求头写入日志。 */
    private static Integer httpStatus(Throwable failure) {
        for (int depth = 0; failure != null && depth < 8; depth++, failure = failure.getCause()) {
            if (failure instanceof HttpDataSource.InvalidResponseCodeException) return ((HttpDataSource.InvalidResponseCodeException) failure).responseCode;
        }
        return null;
    }

    private boolean currentEvent() {
        MediaItem current = exoPlayer.getCurrentMediaItem();
        if (current == null) return true;
        try { return playbackPolicy.isCurrent(Long.parseLong(current.mediaId)); }
        catch (NumberFormatException exception) { return false; }
    }

    private void updateActiveCacheKeys() {
        java.util.HashSet<String> keys = new java.util.HashSet<>();
        for (int index = Math.max(0, exoPlayer.getCurrentMediaItemIndex()); index < exoPlayer.getMediaItemCount(); index++) {
            addCacheKey(keys, exoPlayer.getMediaItemAt(index));
        }
        audioCacheEvictor.setProtectedKeys(simpleCache, keys);
    }

    private void protectCacheItems(MediaItem current, MediaItem incoming) {
        java.util.HashSet<String> keys = new java.util.HashSet<>();
        addCacheKey(keys, current);
        addCacheKey(keys, incoming);
        audioCacheEvictor.setProtectedKeys(simpleCache, keys);
    }

    private void addCacheKey(java.util.Set<String> keys, MediaItem item) {
        if (item == null || item.localConfiguration == null) return;
        Uri uri = item.localConfiguration.uri;
        if ("http".equals(uri.getScheme()) || "https".equals(uri.getScheme())) {
            keys.add(item.localConfiguration.customCacheKey == null ? uri.toString() : item.localConfiguration.customCacheKey);
        }
    }

    private boolean isLocal() {
        MediaItem current = exoPlayer.getCurrentMediaItem();
        if (current == null || current.localConfiguration == null) return false;
        String scheme = current.localConfiguration.uri.getScheme();
        return "content".equals(scheme) || "file".equals(scheme);
    }

    private MediaItem item(JSObject data, long generation) {
        Bundle extras = new Bundle();
        extras.putString("requestId", data.optString("requestId", ""));
        if (data.has("context")) extras.putString("context", data.optJSONObject("context") == null ? "{}" : data.optJSONObject("context").toString());
        MediaItem.Builder builder = new MediaItem.Builder().setMediaId(Long.toString(generation)).setUri(data.optString("source", ""))
                .setMediaMetadata(metadata(data, extras));
        JSONObject context = data.optJSONObject("context");
        String cacheKey = context == null ? "" : context.optString("cacheKey", "");
        if (!cacheKey.isEmpty() && cacheKey.length() <= 512) {
            builder.setCustomCacheKey(cacheKey);
            String source = data.optString("source", "");
            if (context.optBoolean("cacheEnabled", true) && (source.startsWith("https://") || source.startsWith("http://"))) {
                preferences.edit().putString("cacheSource:" + cacheKey, source).apply();
            }
        }
        return builder.build();
    }

    private DefaultMediaSourceFactory sourceFactory(MediaItem item) {
        if (!cacheReadEnabled(item)) return uncachedMediaSourceFactory;
        return cacheEnabled(item) ? cachedMediaSourceFactory : readOnlyMediaSourceFactory;
    }

    /** 故障恢复只绕过本次来源的缓存读取，不清理其他歌曲，也不改变音质身份。 */
    private boolean cacheReadEnabled(MediaItem item) {
        Bundle extras = item.mediaMetadata.extras;
        if (extras == null) return true;
        try { return new JSONObject(extras.getString("context", "{}")).optBoolean("cacheReadEnabled", true); }
        catch (JSONException exception) { return false; }
    }

    private boolean cacheEnabled(MediaItem item) {
        Bundle extras = item.mediaMetadata.extras;
        if (extras == null) return true;
        try { return new JSONObject(extras.getString("context", "{}")).optBoolean("cacheEnabled", true); }
        catch (JSONException exception) { return false; }
    }

    JSObject getCachedSource(String cacheKey) {
        long length = cacheKey.isEmpty() ? -1 : ContentMetadata.getContentLength(simpleCache.getContentMetadata(cacheKey));
        String source = preferences.getString("cacheSource:" + cacheKey, "");
        boolean complete = length > 0 && !source.isEmpty() && simpleCache.isCached(cacheKey, 0, length);
        JSObject result = new JSObject();
        result.put("source", complete ? source : JSONObject.NULL);
        result.put("complete", complete);
        return result;
    }

    JSObject writeAudioChunk(JSObject data) throws Exception {
        String id = data.optString("id", "");
        if (!AudioFiles.isSafeId(id)) throw new IllegalArgumentException("音频文件标识无效");
        String encoded = data.optString("data", "");
        if (encoded.length() > 350000) throw new IllegalArgumentException("音频分块超过 256KiB");
        byte[] bytes = Base64.decode(encoded, Base64.DEFAULT);
        File root = bridgeRoot();
        if (!root.exists() && !root.mkdirs()) throw new java.io.IOException("无法创建音频缓存目录");
        File partial = new File(root, id + ".part");
        File completed = new File(root, id + ".audio");
        boolean append = data.optBoolean("append", false);
        if (isActiveFile(partial) || isActiveFile(completed)) throw new IllegalStateException("不能改写正在播放的音频");
        if (append && !partial.isFile()) throw new IllegalArgumentException("音频分块顺序不正确");
        long fileBytes = append ? partial.length() : 0;
        long totalBytes = bridgeBytes() - (append ? 0 : partial.length());
        if (bytes.length > 256 * 1024 || fileBytes > AudioFiles.LIMIT - bytes.length) {
            throw new IllegalArgumentException("音频分块或单文件超过缓存上限");
        }
        if (!AudioFiles.fitsBudget(fileBytes, totalBytes, bytes.length)) {
            File[] unused = root.listFiles();
            if (unused != null) {
                java.util.Arrays.sort(unused, java.util.Comparator.comparingLong(File::lastModified));
                for (File candidate : unused) {
                    if (candidate.equals(partial) || isActiveFile(candidate)) continue;
                    long size = candidate.length();
                    if (candidate.delete()) totalBytes -= size;
                    if (AudioFiles.fitsBudget(fileBytes, totalBytes, bytes.length)) break;
                }
            }
        }
        if (!AudioFiles.fitsBudget(fileBytes, totalBytes, bytes.length)) throw new IllegalStateException("转存音频超过 256MiB 缓存上限，请清理缓存");
        try (FileOutputStream stream = new FileOutputStream(partial, append)) { stream.write(bytes); }
        File result = partial;
        if (data.optBoolean("complete", false)) {
            if (completed.exists() && !completed.delete()) throw new java.io.IOException("无法替换音频缓存");
            if (!partial.renameTo(completed)) throw new java.io.IOException("无法完成音频缓存写入");
            result = completed;
        }
        JSObject response = new JSObject();
        response.put("source", Uri.fromFile(result).toString());
        return response;
    }

    void removeAudioFile(String source) throws Exception {
        Uri uri = Uri.parse(source);
        if (!"file".equals(uri.getScheme())) throw new IllegalArgumentException("只能移除应用转存的音频文件");
        File file = new File(uri.getPath() == null ? "" : uri.getPath()).getCanonicalFile();
        if (!bridgeRoot().getCanonicalFile().equals(file.getParentFile())) throw new SecurityException("音频文件不属于应用缓存");
        if (isActiveFile(file)) throw new IllegalStateException("不能移除正在播放或预备的音频");
        if (file.exists() && !file.delete()) throw new java.io.IOException("移除音频缓存失败");
    }

    private File bridgeRoot() { return new File(getCacheDir(), "bridge-audio"); }
    private long bridgeBytes() {
        long size = 0;
        File[] files = bridgeRoot().listFiles();
        if (files != null) for (File file : files) size += file.length();
        return size;
    }

    private boolean isActiveFile(File file) throws java.io.IOException {
        File canonical = file.getCanonicalFile();
        for (int i = 0; i < exoPlayer.getMediaItemCount(); i++) {
            MediaItem item = exoPlayer.getMediaItemAt(i);
            if (item.localConfiguration == null) continue;
            Uri uri = item.localConfiguration.uri;
            if ("file".equals(uri.getScheme()) && uri.getPath() != null && canonical.equals(new File(uri.getPath()).getCanonicalFile())) return true;
        }
        return false;
    }

    private void validateLocalUri(Uri uri) {
        if ("file".equals(uri.getScheme())) {
            try {
                File file = new File(uri.getPath() == null ? "" : uri.getPath()).getCanonicalFile();
                if (!bridgeRoot().getCanonicalFile().equals(file.getParentFile()) || !file.getName().endsWith(".audio") || !file.isFile()) {
                    throw new SecurityException("只能播放应用转存的完整音频文件");
                }
                if (!file.setLastModified(System.currentTimeMillis())) Log.w(TAG, "无法更新转存音频最近使用时间");
            } catch (java.io.IOException exception) { throw new IllegalArgumentException("音频缓存路径无效"); }
        }
        if ("content".equals(uri.getScheme())) {
            boolean allowed = getContentResolver().getPersistedUriPermissions().stream().anyMatch(permission -> {
                try {
                    return permission.isReadPermission() && java.util.Objects.equals(permission.getUri().getAuthority(), uri.getAuthority())
                            && DocumentsContract.getTreeDocumentId(permission.getUri()).equals(DocumentsContract.getTreeDocumentId(uri));
                } catch (IllegalArgumentException exception) { return false; }
            });
            if (!allowed) throw new SecurityException("本地音频目录尚未授权，请重新选择目录");
        }
    }

    private MediaMetadata metadata(JSObject data, Bundle extras) {
        MediaMetadata.Builder builder = new MediaMetadata.Builder().setTitle(data.optString("title", "Folia"))
                .setArtist(data.optString("artist", "")).setAlbumTitle(data.optString("album", "")).setExtras(extras);
        String artwork = data.optString("artwork", "");
        if (!artwork.isEmpty()) builder.setArtworkUri(Uri.parse(artwork));
        return builder.build();
    }

    private JSObject serialize(MediaItem item) {
        JSObject data = new JSObject();
        if (item == null || item.localConfiguration == null) return data;
        data.put("source", item.localConfiguration.uri.toString());
        data.put("title", item.mediaMetadata.title == null ? "" : item.mediaMetadata.title.toString());
        data.put("artist", item.mediaMetadata.artist == null ? "" : item.mediaMetadata.artist.toString());
        data.put("album", item.mediaMetadata.albumTitle == null ? "" : item.mediaMetadata.albumTitle.toString());
        data.put("artwork", item.mediaMetadata.artworkUri == null ? "" : item.mediaMetadata.artworkUri.toString());
        Bundle extras = item.mediaMetadata.extras;
        data.put("requestId", extras == null ? "" : extras.getString("requestId", ""));
        if (extras != null && extras.containsKey("context")) {
            try { data.put("context", new JSONObject(extras.getString("context", "{}"))); }
            catch (JSONException exception) { Log.w(TAG, "跳过无法解析的曲目信息"); }
        }
        return data;
    }

    private void persist() {
        if (preferences == null || exoPlayer == null || restoring) return;
        int index = exoPlayer.getCurrentMediaItemIndex();
        JSObject data = serialize(exoPlayer.getCurrentMediaItem());
        data.put("deckId", deckId);
        data.put("position", exoPlayer.getCurrentPosition() / 1000d);
        data.put("loop", exoPlayer.getRepeatMode() == Player.REPEAT_MODE_ONE);
        if (index + 1 < exoPlayer.getMediaItemCount()) data.put("next", serialize(exoPlayer.getMediaItemAt(index + 1)));
        preferences.edit().putString("playback", data.toString()).putBoolean("wasPlaying", playbackPolicy.wantsPlayback()).apply();
        lastPersist = System.currentTimeMillis();
    }

    private void restore() {
        String saved = preferences.getString("playback", "");
        boolean wasPlaying = preferences.getBoolean("wasPlaying", false);
        boolean resume = playbackPolicy.shouldRestore(preferences.getBoolean("autoResume", false), wasPlaying);
        if (saved.isEmpty()) return;
        restoring = true;
        try {
            JSObject data = new JSObject(saved);
            if (data.optString("source", "").isEmpty()) return;
            data.put("playWhenReady", false);
            load(data);
            JSONObject next = data.optJSONObject("next");
            if (next != null) setNext(new JSObject(next.toString()));
            if (resume) {
                long resumeSession = Long.parseLong(exoPlayer.getCurrentMediaItem().mediaId);
                exoPlayer.setVolume(0);
                play();
                for (int step = 1; step <= 10; step++) {
                    final int progress = step;
                    handler.postDelayed(() -> {
                        if (!playbackPolicy.isSession(resumeSession)) return;
                        exoPlayer.setVolume(muted ? 0 : playbackPolicy.wantsPlayback() ? volume * progress / 10f : volume);
                    }, step * 100L);
                }
            }
            Log.i(TAG, String.format(Locale.ROOT, "恢复播放状态 autoResume=%s", resume));
        } catch (Exception exception) {
            error = "无法恢复上次播放，请重新选择歌曲";
            Log.e(TAG, String.format(Locale.ROOT, "恢复播放失败 type=%s", exception.getClass().getSimpleName()));
        } finally { restoring = false; persist(); }
    }

    private static long milliseconds(double seconds) { return (long) (Math.max(0, Double.isFinite(seconds) ? seconds : 0) * 1000); }
    private void publish() { if (exoPlayer != null) for (Listener listener : listeners) listener.onState(state()); }
    private void action(String value) { for (Listener listener : listeners) listener.onAction(value); }

    @Override public void onTaskRemoved(Intent rootIntent) {
        persist();
        if (!exoPlayer.getPlayWhenReady()) stopSelf();
    }

    @Override public void onDestroy() {
        persist();
        handler.removeCallbacksAndMessages(null);
        listeners.clear();
        if (mediaSession != null) mediaSession.release();
        if (exoPlayer != null) exoPlayer.release();
        if (simpleCache != null) simpleCache.release();
        super.onDestroy();
        Log.i(TAG, "原生播放服务已释放");
    }
}
