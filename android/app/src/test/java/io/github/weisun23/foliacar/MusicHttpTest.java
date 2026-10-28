package io.github.weisun23.foliacar;

import org.junit.Test;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.URI;
import java.util.LinkedHashMap;
import java.util.Map;
import static org.junit.Assert.*;

/** 三家音乐请求仅访问平台 HTTPS，并在跨域时剥离凭据。 */
public class MusicHttpTest {
    @Test public void allowsPlatformHttpsButRejectsSuffixSpoofAndCredentials() throws Exception {
        assertTrue(MusicHttp.isAllowed(new URI("https://interface3.music.163.com/eapi")));
        assertTrue(MusicHttp.isAllowed(new URI("https://ssl.ptlogin2.weiyun.com/check")));
        assertFalse(MusicHttp.isAllowed(new URI("http://music.163.com/api")));
        assertFalse(MusicHttp.isAllowed(new URI("https://music.163.com.evil.com/api")));
        assertFalse(MusicHttp.isAllowed(new URI("https://user:secret@music.163.com/api")));
        assertFalse(MusicHttp.isAllowed(new URI("https://music.163.com:444/api")));
    }

    @Test public void redirectToAnotherHostNeverForwardsCookiesOrAuth() throws Exception {
        Map<String, String> original = new LinkedHashMap<>();
        original.put("cOoKiE", "private-session");
        original.put("Authorization", "private-auth");
        original.put("Accept", "application/json");
        Map<String, String> next = MusicHttp.redirectHeaders(original, new URI("https://u.y.qq.com"), new URI("https://y.qq.com"));
        assertEquals(1, next.size());
        assertEquals("application/json", next.get("Accept"));
        assertEquals(3, original.size());
    }

    @Test public void binaryResponseIsUnchangedAndOversizeFails() throws Exception {
        byte[] body = new byte[]{0, (byte) 255, 13, 10};
        assertArrayEquals(body, MusicHttp.readLimited(new ByteArrayInputStream(body), 4));
        try {
            MusicHttp.readLimited(new ByteArrayInputStream(body), 3);
            fail("超过字节预算的响应必须失败");
        } catch (IOException expected) { assertTrue(expected.getMessage().contains("上限")); }
    }
}
