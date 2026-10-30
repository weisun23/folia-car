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
    @Test public void privatePlaybackInfoAllowsOnlyVerifiedHttpsHostAndRootPath() throws Exception {
        assertTrue(MusicHttp.isAllowedPlatform("qishui", new URI("https://vod-luna.douyin.com/?Action=GetPlayInfo")));
        assertFalse(MusicHttp.isAllowed(new URI("https://vod-luna.douyin.com/?Action=GetPlayInfo")));
        for (String address : new String[]{"http://vod-luna.douyin.com/", "https://vod-luna.douyin.com.evil.test/", "https://sub.vod-luna.douyin.com/", "https://vod-luna.douyin.com/other", "https://a:b@vod-luna.douyin.com/", "https://vod-luna.douyin.com:8443/"}) {
            assertFalse(MusicHttp.isAllowedPlatform("qishui", new URI(address)));
        }
        assertFalse(MusicHttp.isAllowedPlatform("bodian", new URI("https://vod-luna.douyin.com/")));
    }

    @Test public void mediaInfoNeverReceivesAccountHeadersOrWriteRequests() throws Exception {
        URI target = new URI("https://vod-luna.douyin.com/?Action=GetPlayInfo");
        Map<String, String> original = new LinkedHashMap<>();
        original.put("Accept", "application/json"); original.put("User-Agent", "qa-player");
        original.put("Cookie", "qa-cookie"); original.put("Authorization", "qa-auth");
        original.put("Access-Token", "qa-token"); original.put("Ticket-Guard-Client-Data", "qa-guard");
        Map<String, String> outgoing = MusicHttp.platformHeaders("qishui", target, "GET", original, null);
        assertEquals(2, outgoing.size()); assertEquals("application/json", outgoing.get("Accept"));
        assertEquals(6, original.size());
        for (String method : new String[]{"POST", "PUT", "DELETE", "HEAD"}) {
            try { MusicHttp.platformHeaders("qishui", target, method, original, null); fail("媒体信息只允许GET"); }
            catch (SecurityException expected) { /* 不允许把受信媒体目标当作账号或写入接口。 */ }
        }
        try { MusicHttp.platformHeaders("qishui", target, "GET", original, new byte[]{1}); fail("媒体信息不得携带正文"); }
        catch (SecurityException expected) { /* 保留GET无正文边界。 */ }
    }

    @Test public void allowsOnlyExactYoutubePublicMetadataHosts() throws Exception {
        assertTrue(MusicHttp.isAllowed(new URI("https://music.youtube.com/youtubei/v1/search")));
        assertTrue(MusicHttp.isAllowed(new URI("https://www.youtube.com/sw.js_data")));
        assertTrue(MusicHttp.isAllowed(new URI("https://youtubei.googleapis.com/youtubei/v1/browse")));
        assertFalse(MusicHttp.isAllowed(new URI("https://evil.music.youtube.com/youtubei/v1/search")));
        assertFalse(MusicHttp.isAllowed(new URI("https://music.youtube.com.evil.test/youtubei/v1/search")));
        assertFalse(MusicHttp.isAllowed(new URI("https://accounts.google.com/")));
        assertFalse(MusicHttp.isAllowed(new URI("https://rr1.googlevideo.com/videoplayback")));
    }

    @Test public void privateProtocolsHaveExactSeparateHostAllowLists() throws Exception {
        assertTrue(MusicHttp.isAllowedPlatform("qishui", new URI("https://open.douyin.com/a")));
        assertTrue(MusicHttp.isAllowedPlatform("qishui", new URI("https://open.qishui.com/a")));
        assertTrue(MusicHttp.isAllowedPlatform("qishui", new URI("https://open-client.douyin.com/a")));
        assertTrue(MusicHttp.isAllowedPlatform("bodian", new URI("https://bd-api.kuwo.cn/a")));
        assertTrue(MusicHttp.isAllowedPlatform("bodian", new URI("https://mlyric.kuwo.cn/a")));
        assertFalse(MusicHttp.isAllowedPlatform("bodian", new URI("https://open.douyin.com/a")));
        assertFalse(MusicHttp.isAllowedPlatform("qishui", new URI("https://sub.open.douyin.com/a")));
        assertFalse(MusicHttp.isAllowedPlatform("qishui", new URI("https://open.douyin.com.evil/a")));
        assertFalse(MusicHttp.isAllowedPlatform("qishui", new URI("http://open.douyin.com/a")));
        assertFalse(MusicHttp.isAllowedPlatform("bodian", new URI("https://a:b@bd-api.kuwo.cn/a")));
        assertFalse(MusicHttp.isAllowedPlatform("bodian", new URI("https://bd-api.kuwo.cn:8443/a")));
        assertFalse(MusicHttp.isAllowed(new URI("https://open.douyin.com/a")));
    }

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
