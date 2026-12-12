package io.github.weisun23.foliacar;

import android.app.Activity;
import android.content.Intent;
import android.util.Log;
import com.getcapacitor.JSObject;
import org.json.JSONObject;
import java.lang.ref.WeakReference;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** 官方 IFrame 的前台控制状态；不提供音频URL、缓存、后台播放或账号凭据。 */
final class OfficialYoutubePlayback {
    private static final Pattern SOURCE = Pattern.compile("^folia-youtube://watch/([A-Za-z0-9_-]{11})$");
    private static WeakReference<OfficialYoutubePlayback> selected = new WeakReference<>(null);
    private final String token = UUID.randomUUID().toString();
    private final Consumer<JSObject> listener;
    private final Consumer<JSObject> nextListener;
    private WeakReference<OfficialYoutubeActivity> activity = new WeakReference<>(null);
    private String source = "";
    private String deckId = "main";
    private String requestId = "";
    private JSONObject context = new JSObject();
    private JSObject next;
    private long generation;
    private double position;
    private double startPosition;
    private double duration;
    private double volume = 1;
    private boolean muted;
    private boolean foreground;
    private boolean ready;
    private boolean playing;
    private boolean wantsPlay;
    private boolean buffering;
    private boolean ended;
    private boolean loop;
    private int previousPlayerState = -1;
    private String error;

    OfficialYoutubePlayback(Consumer<JSObject> listener, Consumer<JSObject> nextListener) {
        this.listener = listener; this.nextListener = nextListener;
    }

    static String videoId(String source) {
        if (source == null) return null;
        Matcher match = SOURCE.matcher(source);
        return match.matches() ? match.group(1) : null;
    }

    static boolean isActuallyPlaying(int playerState, boolean foreground, boolean ready) {
        return playerState == 1 && foreground && ready;
    }

    static OfficialYoutubePlayback selected(String token) {
        OfficialYoutubePlayback playback = selected.get();
        return playback != null && playback.token.equals(token) ? playback : null;
    }

    /** 只准备控制标识；页面恢复或暂停加载均不打开 Activity。 */
    void load(JSObject data) {
        String requestedSource = data.optString("source", "");
        if (videoId(requestedSource) == null) throw new IllegalArgumentException("YouTube 控制标识无效");
        boolean same = source.equals(requestedSource);
        source = requestedSource; deckId = data.optString("deckId", "main"); requestId = data.optString("requestId", "");
        JSONObject suppliedContext = data.optJSONObject("context");
        context = suppliedContext == null ? new JSObject() : suppliedContext;
        loop = data.optBoolean("loop", false); next = null; error = null;
        generation++;
        selected = new WeakReference<>(this);
        if (!same) {
            position = 0; duration = 0; startPosition = finitePosition(data.optDouble("position", 0));
            ready = false; playing = false; wantsPlay = false; buffering = false; ended = false; previousPlayerState = -1;
            OfficialYoutubeActivity current = activity.get();
            if (current != null) current.command(configuration("cue"));
        } else if (!data.optBoolean("playWhenReady", false)) pause();
        publish();
        Log.i("FoliaYoutube", String.format(java.util.Locale.ROOT, "官方前台视频已准备 generation=%d reuse=%s", generation, same));
    }

    /** 明确播放意图才进入官方视频界面，后台请求不能启动或恢复隐藏视频。 */
    void play(Activity launcher) {
        OfficialYoutubeActivity current = activity.get();
        if (current == null && (launcher == null || !launcher.hasWindowFocus())) {
            throw new IllegalStateException("请在应用前台打开 YouTube 官方播放器");
        }
        wantsPlay = true; error = null;
        if (current != null && foreground) current.command(configuration(ended ? "restart" : "play"));
        else {
            if (videoId(source) == null) throw new IllegalStateException("请先选择 YouTube 视频");
            launcher.startActivity(new Intent(launcher, OfficialYoutubeActivity.class).putExtra("playbackToken", token));
        }
        publish();
    }

    void pause() {
        wantsPlay = false;
        OfficialYoutubeActivity current = activity.get();
        if (current != null) current.command(configuration("pause"));
        publish();
    }

    void seek(double seconds) {
        startPosition = finitePosition(seconds);
        OfficialYoutubeActivity current = activity.get();
        if (current != null && foreground) current.command(configuration("seek"));
    }

    void setVolume(double value, boolean isMuted) {
        volume = Double.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1; muted = isMuted;
        OfficialYoutubeActivity current = activity.get();
        if (current != null) current.command(configuration("volume"));
    }

    void setLoop(boolean value) { loop = value; }
    void setNext(JSObject data) { next = data.optString("source", "").isEmpty() ? null : data; }
    /** 视频播放期间预备的歌曲尚未进入 Media3 队列，清缓存时需要单独保护。 */
    JSONObject preparedContext() { return next == null ? null : next.optJSONObject("context"); }
    void setMetadata(JSObject data) {
        OfficialYoutubeActivity current = activity.get();
        if (current != null) current.setTitle(data.optString("title", "YouTube"));
    }

    boolean isForeground() { return foreground && activity.get() != null; }
    boolean hasReadyPlayer() { return ready; }
    long generation() { return generation; }
    String token() { return token; }
    String currentRequestId() { return requestId; }
    String currentDeckId() { return deckId; }

    /** 只发布最近一次 IFrame 轮询观察到的位置与播放状态，不按时钟推进。 */
    JSObject state() {
        JSObject state = new JSObject();
        state.put("backend", "youtube-official"); state.put("deckId", deckId); state.put("requestId", requestId); state.put("source", source);
        state.put("position", position); state.put("duration", duration); state.put("buffered", 0);
        state.put("playing", foreground && playing); state.put("playWhenReady", foreground && wantsPlay);
        state.put("buffering", foreground && buffering); state.put("ended", ended); state.put("resumeEligible", false);
        state.put("error", error == null ? JSONObject.NULL : error); state.put("context", context);
        return state;
    }

    JSObject configuration(String kind) {
        JSObject config = new JSObject();
        config.put("kind", kind); config.put("videoId", videoId(source)); config.put("start", startPosition);
        config.put("volume", volume * 100); config.put("muted", muted); config.put("play", wantsPlay);
        return config;
    }

    void attach(OfficialYoutubeActivity current) {
        activity = new WeakReference<>(current); foreground = true; ready = false; playing = false;
        buffering = wantsPlay; previousPlayerState = -1; publish();
    }

    /** 任何前台丢失均停止视频；再次播放需要用户重新进入官方界面。 */
    void background(OfficialYoutubeActivity current) {
        if (activity.get() != current) return;
        foreground = false; ready = false; playing = false; wantsPlay = false; buffering = false; next = null;
        startPosition = position; activity.clear(); generation++; publish();
        Log.i("FoliaYoutube", "官方视频离开前台，已停止播放");
    }

    void stop() {
        generation++; foreground = false; playing = false; ready = false; wantsPlay = false; buffering = false; next = null;
        OfficialYoutubeActivity current = activity.get(); activity.clear();
        if (current != null) current.stopAndFinish();
        if (selected.get() == this) selected.clear();
    }

    void loadFailed(OfficialYoutubeActivity current, String message) {
        if (activity.get() != current || !foreground) return;
        error = message; wantsPlay = false; buffering = false; current.showLoadFailure(message); current.command(configuration("pause")); publish();
        Log.w("FoliaYoutube", "官方嵌入播放器未就绪，可在界面打开官方应用");
    }

    /** 来自受控外层的只读快照；跨视频、旧请求和后台回调一律忽略。 */
    void acceptSnapshot(OfficialYoutubeActivity current, long expectedGeneration, JSONObject snapshot) {
        if (activity.get() != current || !foreground || expectedGeneration != generation) return;
        boolean observedReady = snapshot.optBoolean("ready", false);
        String observedId = snapshot.optString("videoId", "");
        if (observedReady && !videoId(source).equals(observedId)) return;
        ready = observedReady;
        int playerState = snapshot.optInt("state", -1);
        if (ready) {
            position = finitePosition(snapshot.optDouble("position", position));
            duration = finitePosition(snapshot.optDouble("duration", duration));
            startPosition = position;
        }
        playing = isActuallyPlaying(playerState, foreground, ready);
        buffering = ready && playerState == 3;
        if (playing) { if (previousPlayerState != 1) wantsPlay = true; error = null; }
        else if (playerState == 2) wantsPlay = false;
        String failure = snapshot.optString("error", "");
        if (!failure.isEmpty() && !"null".equals(failure)) {
            error = "YouTube 官方播放器无法播放（" + failure + "），可打开官方应用";
            wantsPlay = false; buffering = false;
        }
        ended = ready && playerState == 0;
        previousPlayerState = playerState;
        if (ended && loop && wantsPlay) { ended = false; startPosition = 0; current.command(configuration("restart")); }
        else if (ended && next != null && wantsPlay) {
            JSObject prepared = next; next = null; wantsPlay = false; nextListener.accept(prepared); return;
        } else if (ended) wantsPlay = false;
        publish();
    }

    private void publish() { listener.accept(state()); }
    private static double finitePosition(double value) { return Double.isFinite(value) ? Math.max(0, value) : 0; }
}
