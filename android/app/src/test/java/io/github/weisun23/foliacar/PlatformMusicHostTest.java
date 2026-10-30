package io.github.weisun23.foliacar;

import org.junit.Test;
import static org.junit.Assert.*;

/** 公开桥只能分派已发布的业务操作，不能暴露签名、任意 HTTP 或会话。 */
public class PlatformMusicHostTest {
    @Test public void onlyKnownProviderBusinessOperationsAreAccepted() {
        assertTrue(PlatformMusicHost.isAllowedOperation("qishui", "login_status"));
        assertTrue(PlatformMusicHost.isAllowedOperation("bodian", "audio"));
        assertTrue(PlatformMusicHost.isAllowedOperation("bodian", "user_albums"));
        assertFalse(PlatformMusicHost.isAllowedOperation("qishui", "user_albums"));
        assertFalse(PlatformMusicHost.isAllowedOperation("qishui", "requestHttp"));
        assertFalse(PlatformMusicHost.isAllowedOperation("qishui", "readState"));
        assertFalse(PlatformMusicHost.isAllowedOperation("other", "search"));
        assertFalse(PlatformMusicHost.isAllowedOperation("bodian", null));
    }
}
