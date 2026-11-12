package io.github.weisun23.foliacar;

/** 不依赖 Android 的播放意图和请求生命周期策略。 */
final class PlaybackPolicy {
    private long generation;
    private long current;
    private long session;
    private long next = -1;
    private boolean restoreChecked;
    private boolean wantsPlayback;
    /** 仅本次人工启动或图标重入持有，不写持久化，独立于后台服务的 wasPlaying。 */
    private boolean appLaunchPending;

    /** 系统重建、WebView 崩溃恢复与开机显示窗口都不代表用户重新启动软件。 */
    void recordAppLaunch(boolean restoredActivity, boolean launcherIntent, boolean bootLaunch) {
        appLaunchPending = !restoredActivity && launcherIntent && !bootLaunch;
    }

    /** 消费后不能因网页重载、设置返回或重试恢复而再次强制播放。 */
    boolean consumeAppLaunch() {
        boolean pending = appLaunchPending;
        appLaunchPending = false;
        return pending;
    }

    /** 已加载页面重入时同步消费，开关关闭或没有歌曲也不能留下迟到播放请求。 */
    boolean consumeAppLaunchPlayback(boolean autoResume, boolean hasSource) {
        boolean requested = consumeAppLaunch();
        return requested && autoResume && hasSource;
    }

    boolean shouldRestore(boolean autoResume, boolean wasPlaying) {
        if (restoreChecked) return false;
        restoreChecked = true;
        return autoResume && wasPlaying;
    }

    long beginLoad() { current = ++generation; session = current; next = -1; return current; }
    boolean isCurrent(long value) { return value == current || value == next; }
    void userPlay() { wantsPlayback = true; }
    void userPause() { wantsPlayback = false; }
    boolean wantsPlayback() { return wantsPlayback; }
    long queueNext() { next = ++generation; return next; }
    void promote(long value) { if (value == next) { current = value; next = -1; } }
    static boolean canBootPlayback(int sdkInt, boolean autoResume, boolean wasPlaying) {
        return sdkInt < 35 && autoResume && wasPlaying;
    }
    boolean isSession(long value) { return value == session; }
    void userStop() { wantsPlayback = false; }
    static long playPosition(boolean ended, long position) { return ended ? 0 : position; }
    void clearNext() { next = -1; }
    boolean resumeEligible(boolean autoResume, boolean activePlayback) { return wantsPlayback && (autoResume || activePlayback); }
    static boolean shouldPauseRequest(String requestedId, String currentId) {
        return requestedId == null || requestedId.equals(currentId);
    }
}
