package io.github.weisun23.foliacar;

/** 不依赖 Android 的播放意图和请求生命周期策略。 */
final class PlaybackPolicy {
    private long generation;
    private long current;
    private long session;
    private long next = -1;
    private boolean restoreChecked;
    private boolean wantsPlayback;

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
