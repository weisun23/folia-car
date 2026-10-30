package io.github.weisun23.foliacar;

import org.junit.Test;
import static org.junit.Assert.*;

/** 官方视频必须使用严格控制URI且只有前台实测播放状态才报告正在播放。 */
public class OfficialYoutubePlaybackTest {
    @Test public void exactControlUriIsSeparateFromMedia3AndRejectsUrlSmuggling() {
        assertEquals("dQw4w9WgXcQ", OfficialYoutubePlayback.videoId("folia-youtube://watch/dQw4w9WgXcQ"));
        for (String source : new String[]{"https://www.youtube.com/watch?v=dQw4w9WgXcQ", "folia-youtube://watch/short",
                "folia-youtube://watch/dQw4w9WgXcQ?x=1", "folia-youtube://evil/watch/dQw4w9WgXcQ", "folia-youtube://watch/dQw4w9WgXcQ/", "folia-youtube://watch/%64Qw4w9WgXcQ"}) {
            assertNull(OfficialYoutubePlayback.videoId(source));
        }
    }

    @Test public void onlyActualReadyForegroundPlayerStateCanReportPlaying() {
        assertTrue(OfficialYoutubePlayback.isActuallyPlaying(1, true, true));
        assertFalse(OfficialYoutubePlayback.isActuallyPlaying(1, false, true));
        assertFalse(OfficialYoutubePlayback.isActuallyPlaying(1, true, false));
        for (int state : new int[]{-1, 0, 2, 3, 5}) assertFalse(OfficialYoutubePlayback.isActuallyPlaying(state, true, true));
    }
}
