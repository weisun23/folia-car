package io.github.weisun23.foliacar;

import org.junit.Test;
import static org.junit.Assert.*;

/** 验证恢复策略不会让暂停或旧请求重新控制声音。 */
public class PlaybackPolicyTest {
    @Test public void explicitNewLauncherStartIsConsumedOnlyOnce() {
        PlaybackPolicy policy = new PlaybackPolicy();
        policy.recordAppLaunch(false, true, false);
        assertTrue(policy.consumeAppLaunch());
        assertFalse(policy.consumeAppLaunch());
    }

    @Test public void activityRecreationAndBootWindowNeverBecomeUserLaunches() {
        PlaybackPolicy policy = new PlaybackPolicy();
        policy.recordAppLaunch(true, true, false);
        assertFalse(policy.consumeAppLaunch());
        policy.recordAppLaunch(false, true, true);
        assertFalse(policy.consumeAppLaunch());
        policy.recordAppLaunch(false, false, false);
        assertFalse(policy.consumeAppLaunch());
    }

    @Test public void launcherReentryPlaysPausedSongOnceWhenEnabled() {
        PlaybackPolicy policy = new PlaybackPolicy();
        policy.recordAppLaunch(false, true, false);
        assertTrue(policy.consumeAppLaunch());
        policy.userPause();
        policy.recordAppLaunch(false, true, false);
        assertTrue(policy.consumeAppLaunchPlayback(true, true));
        assertFalse(policy.consumeAppLaunchPlayback(true, true));
        assertFalse(policy.consumeAppLaunch());
    }

    @Test public void disabledOrEmptyLauncherReentryCannotLeavePlaybackIntentPending() {
        PlaybackPolicy policy = new PlaybackPolicy();
        policy.recordAppLaunch(false, true, false);
        assertFalse(policy.consumeAppLaunchPlayback(false, true));
        assertFalse(policy.consumeAppLaunchPlayback(true, true));
        policy.recordAppLaunch(false, true, false);
        assertFalse(policy.consumeAppLaunchPlayback(true, false));
        assertFalse(policy.consumeAppLaunchPlayback(true, true));
    }

    @Test public void nonLauncherAndBootReentryNeverRequestPlayback() {
        PlaybackPolicy policy = new PlaybackPolicy();
        policy.recordAppLaunch(false, false, false);
        assertFalse(policy.consumeAppLaunchPlayback(true, true));
        policy.recordAppLaunch(false, true, true);
        assertFalse(policy.consumeAppLaunchPlayback(true, true));
    }

    @Test public void pausedSessionNeverAutoResumes() {
        PlaybackPolicy policy = new PlaybackPolicy();
        assertFalse(policy.shouldRestore(true, false));
    }

    @Test public void disabledPreferenceNeverAutoResumes() {
        PlaybackPolicy policy = new PlaybackPolicy();
        assertFalse(policy.shouldRestore(false, true));
    }

    @Test public void repeatedWakeRestoresOnlyOnce() {
        PlaybackPolicy policy = new PlaybackPolicy();
        assertTrue(policy.shouldRestore(true, true));
        assertFalse(policy.shouldRestore(true, true));
    }

    @Test public void latestGenerationRejectsOldSourceEvents() {
        PlaybackPolicy policy = new PlaybackPolicy();
        long oldGeneration = policy.beginLoad();
        long newGeneration = policy.beginLoad();
        assertFalse(policy.isCurrent(oldGeneration));
        assertTrue(policy.isCurrent(newGeneration));
    }

    @Test public void explicitPausePreventsFocusResume() {
        PlaybackPolicy policy = new PlaybackPolicy();
        policy.userPlay();
        assertTrue(policy.wantsPlayback());
        policy.userPause();
        assertFalse(policy.wantsPlayback());
    }

    @Test public void queuedNextRemainsValidUntilNewLoad() {
        PlaybackPolicy policy = new PlaybackPolicy();
        long first = policy.beginLoad();
        long next = policy.queueNext();
        assertTrue(policy.isCurrent(first));
        assertTrue(policy.isCurrent(next));
        policy.beginLoad();
        assertFalse(policy.isCurrent(first));
        assertFalse(policy.isCurrent(next));
    }

    @Test public void promotingNextRejectsPreviousAndAcceptsFollowingTrack() {
        PlaybackPolicy policy = new PlaybackPolicy();
        long first = policy.beginLoad();
        long second = policy.queueNext();
        policy.promote(second);
        long third = policy.queueNext();
        assertFalse(policy.isCurrent(first));
        assertTrue(policy.isCurrent(second));
        assertTrue(policy.isCurrent(third));
    }

    @Test public void bootPlaybackRespectsPlatformBanAndLastPause() {
        assertTrue(PlaybackPolicy.canBootPlayback(34, true, true));
        assertFalse(PlaybackPolicy.canBootPlayback(35, true, true));
        assertFalse(PlaybackPolicy.canBootPlayback(28, true, false));
        assertFalse(PlaybackPolicy.canBootPlayback(28, false, true));
    }

    @Test public void lateListenerCannotReportErrorForReplacementLoad() {
        PlaybackPolicy policy = new PlaybackPolicy();
        long first = policy.beginLoad();
        policy.promote(policy.queueNext());
        assertTrue(policy.isSession(first));
        long replacement = policy.beginLoad();
        assertFalse(policy.isSession(first));
        assertTrue(policy.isSession(replacement));
    }

    @Test public void explicitStopCannotAutoResumeWhenServiceRebuilds() {
        PlaybackPolicy policy = new PlaybackPolicy();
        policy.userPlay();
        policy.userStop();
        assertFalse(policy.wantsPlayback());
        assertFalse(new PlaybackPolicy().shouldRestore(true, policy.wantsPlayback()));
    }

    @Test public void playAfterEndRestartsButOrdinaryResumeKeepsPosition() {
        assertEquals(0, PlaybackPolicy.playPosition(true, 123000));
        assertEquals(123000, PlaybackPolicy.playPosition(false, 123000));
    }

    @Test public void clearingNextRejectsItsEventsWithoutInvalidatingCurrent() {
        PlaybackPolicy policy = new PlaybackPolicy();
        long current = policy.beginLoad();
        long next = policy.queueNext();
        policy.clearNext();
        assertFalse(policy.isCurrent(next));
        assertTrue(policy.isCurrent(current));
    }

    @Test public void resumeEligibilityKeepsLivePlaybackButClearsAfterPauseOrStop() {
        PlaybackPolicy policy = new PlaybackPolicy();
        policy.userPlay();
        assertTrue(policy.resumeEligible(false, true));
        assertTrue(policy.resumeEligible(true, false));
        policy.userPause();
        assertFalse(policy.resumeEligible(true, true));
        policy.userPlay();
        policy.userStop();
        assertFalse(policy.resumeEligible(true, true));
        assertFalse(new PlaybackPolicy().resumeEligible(true, false));
    }

    @Test public void staleRequestPauseCannotStopNewCurrentTrack() {
        assertFalse(PlaybackPolicy.shouldPauseRequest("outgoing", "incoming"));
        assertFalse(PlaybackPolicy.shouldPauseRequest("", "incoming"));
    }

    @Test public void explicitPauseAndMatchingRequestCanPauseCurrentTrack() {
        assertTrue(PlaybackPolicy.shouldPauseRequest(null, "incoming"));
        assertTrue(PlaybackPolicy.shouldPauseRequest("incoming", "incoming"));
    }
}
