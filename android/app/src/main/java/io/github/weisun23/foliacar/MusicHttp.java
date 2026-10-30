package io.github.weisun23.foliacar;

import java.io.InputStream;
import java.io.IOException;
import java.io.ByteArrayOutputStream;
import java.io.OutputStream;
import java.net.CookieHandler;
import java.net.HttpURLConnection;
import java.net.URI;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.zip.GZIPInputStream;
import java.util.zip.InflaterInputStream;

/** 为 APK 内已适配音乐协议提供原始字节请求，避免按 Content-Type 改写正文。 */
final class MusicHttp {
    static final int MAX_RESPONSE = 8 * 1024 * 1024;
    private static final ThreadLocal<Boolean> PRIVATE_REQUEST = new ThreadLocal<>();
    private static final String[] DOMAIN_SUFFIXES = {"163.com", "163yun.com", "126.net", "qq.com", "kugou.com", "kugou.cloud", "kgimg.com"};

    /** 保留重复响应头，尤其不能把多个 Set-Cookie 压成逗号分隔字符串。 */
    static final class Response {
        final int status;
        final Map<String, List<String>> headers;
        final byte[] data;
        final String url;
        Response(int status, Map<String, List<String>> headers, byte[] data, String url) {
            this.status = status; this.headers = headers; this.data = data; this.url = url;
        }
    }

    static boolean isAllowed(URI uri) {
        if (uri == null || !"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null
                || uri.getUserInfo() != null || (uri.getPort() != -1 && uri.getPort() != 443)) return false;
        String host = uri.getHost().toLowerCase(Locale.ROOT);
        if (host.equals("music.youtube.com") || host.equals("www.youtube.com") || host.equals("youtubei.googleapis.com")) return true;
        if (host.equals("ssl.ptlogin2.weiyun.com") || host.equals("api.tencentmusic.com")) return true;
        for (String suffix : DOMAIN_SUFFIXES) if (host.equals(suffix) || host.endsWith("." + suffix)) return true;
        return false;
    }

    /** 私有协议只能使用各自精确主机，不扩展公开原始请求桥的权限。 */
    static boolean isAllowedPlatform(String provider, URI uri) {
        if (uri == null || !"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null
                || uri.getUserInfo() != null || (uri.getPort() != -1 && uri.getPort() != 443)) return false;
        String host = uri.getHost().toLowerCase(Locale.ROOT);
        if ("qishui".equals(provider)) return host.equals("open.douyin.com") || host.equals("open.qishui.com")
                || host.equals("open-client.douyin.com") || isPlaybackInfo(uri);
        return "bodian".equals(provider) && (host.equals("bd-api.kuwo.cn") || host.equals("mlyric.kuwo.cn"));
    }

    /** 私有会话 HTTP 不跟随重定向，也不接受或写入 WebView 的 Cookie。 */
    static Response requestPlatform(String provider, String url, String method, Map<String, String> headers, byte[] body) throws Exception {
        Map<String, String> outgoing = platformHeaders(provider, new URI(url), method, headers, body);
        if ("bodian".equals(provider)) return BodianHttp.request(url, method, outgoing, body);
        return request(url, method, outgoing, body, true, provider);
    }

    /** 媒体二跳只读取已核验的播放信息，不把账号签名、票据或正文带到媒体服务。 */
    static Map<String, String> platformHeaders(String provider, URI target, String method, Map<String, String> headers, byte[] body) {
        if (!isAllowedPlatform(provider, target)) throw new SecurityException("协议请求目标不在允许范围");
        Map<String, String> outgoing = new LinkedHashMap<>(headers);
        outgoing.keySet().removeIf(name -> name.equalsIgnoreCase("Cookie") || name.equalsIgnoreCase("Cookie2"));
        if (isPlaybackInfo(target)) {
            if (!"GET".equals(method) || body != null) throw new SecurityException("媒体播放信息只允许无正文GET");
            outgoing.keySet().removeIf(name -> !name.equalsIgnoreCase("Accept") && !name.equalsIgnoreCase("Accept-Language") && !name.equalsIgnoreCase("User-Agent"));
        }
        return outgoing;
    }

    private static boolean isPlaybackInfo(URI uri) {
        return "vod-luna.douyin.com".equalsIgnoreCase(uri.getHost()) && ("/".equals(uri.getRawPath()) || "".equals(uri.getRawPath()));
    }

    static Map<String, String> redirectHeaders(Map<String, String> headers, URI from, URI to) {
        Map<String, String> result = new LinkedHashMap<>(headers);
        if (!from.getHost().equalsIgnoreCase(to.getHost())) {
            result.keySet().removeIf(key -> key.equalsIgnoreCase("Cookie") || key.equalsIgnoreCase("Cookie2")
                    || key.equalsIgnoreCase("Authorization") || key.equalsIgnoreCase("Proxy-Authorization"));
        }
        return result;
    }

    static byte[] readLimited(InputStream input, int limit) throws IOException {
        if (input == null) return new byte[0];
        try (InputStream stream = input; ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int read;
            int total = 0;
            while ((read = stream.read(buffer)) != -1) {
                if (Thread.currentThread().isInterrupted()) throw new IOException("音乐请求已取消");
                total += read;
                if (total > limit) throw new IOException("音乐响应超过字节上限");
                output.write(buffer, 0, read);
            }
            return output.toByteArray();
        }
    }

    /** 有限重定向且始终验证目标域，4xx/5xx 正文与成功正文一样按原始字节返回。 */
    static Response request(String url, String method, Map<String, String> headers, byte[] body, boolean manual) throws Exception {
        return request(url, method, headers, body, manual, null);
    }

    private static Response request(String url, String method, Map<String, String> headers, byte[] body, boolean manual, String provider) throws Exception {
        URI current = new URI(url);
        if (!(provider == null ? isAllowed(current) : isAllowedPlatform(provider, current))) throw new SecurityException("只允许访问已适配音乐平台的 HTTPS 接口");
        if (body != null && body.length > MAX_RESPONSE) throw new IOException("音乐请求正文超过字节上限");
        if (!method.matches("GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS")) throw new IllegalArgumentException("不支持的音乐请求方法");
        ensureCookieIsolation();
        PRIVATE_REQUEST.set(true);
        try {
            Map<String, String> outgoing = new LinkedHashMap<>(headers);
            for (int redirects = 0; redirects <= 5; redirects++) {
                if (!(provider == null ? isAllowed(current) : isAllowedPlatform(provider, current))) throw new SecurityException("音乐接口重定向离开允许的平台域名");
                HttpURLConnection connection = (HttpURLConnection) current.toURL().openConnection();
                connection.setInstanceFollowRedirects(false);
                connection.setConnectTimeout(15000);
                connection.setReadTimeout(20000);
                connection.setUseCaches(false);
                connection.setRequestMethod(method);
                try {
                    for (Map.Entry<String, String> header : outgoing.entrySet()) {
                        String name = header.getKey();
                        String value = header.getValue();
                        if (name.indexOf('\r') >= 0 || name.indexOf('\n') >= 0 || value.indexOf('\r') >= 0 || value.indexOf('\n') >= 0) {
                            throw new IllegalArgumentException("音乐请求头无效");
                        }
                        if (name.equalsIgnoreCase("Host") || name.equalsIgnoreCase("Content-Length")
                                || name.equalsIgnoreCase("Transfer-Encoding") || name.equalsIgnoreCase("Accept-Encoding")) continue;
                        connection.setRequestProperty(name, value);
                    }
                    connection.setRequestProperty("Accept-Encoding", "identity");
                    if (body != null && !"GET".equals(method) && !"HEAD".equals(method)) {
                        connection.setDoOutput(true);
                        connection.setFixedLengthStreamingMode(body.length);
                        try (OutputStream output = connection.getOutputStream()) { output.write(body); }
                    }
                    int status = connection.getResponseCode();
                    String location = connection.getHeaderField("Location");
                    if (!manual && location != null && (status == 301 || status == 302 || status == 303 || status == 307 || status == 308)) {
                        if (redirects == 5) throw new IOException("音乐接口重定向次数超出上限");
                        URI next = current.resolve(location);
                        if (!isAllowed(next)) throw new SecurityException("音乐接口重定向离开允许的平台域名");
                        outgoing = redirectHeaders(outgoing, current, next);
                        if (status == 303 || ((status == 301 || status == 302) && "POST".equals(method))) {
                            method = "GET";
                            body = null;
                        }
                        current = next;
                        continue;
                    }
                    InputStream input = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
                    String encoding = connection.getHeaderField("Content-Encoding");
                    if (input != null && "gzip".equalsIgnoreCase(encoding)) input = new GZIPInputStream(input);
                    else if (input != null && "deflate".equalsIgnoreCase(encoding)) input = new InflaterInputStream(input);
                    else if (input != null && encoding != null && !encoding.isEmpty() && !"identity".equalsIgnoreCase(encoding)) {
                        input.close();
                        throw new IOException("音乐接口返回暂不支持的压缩格式");
                    }
                    return new Response(status, new LinkedHashMap<>(connection.getHeaderFields()),
                            readLimited(input, MAX_RESPONSE), current.toString());
                } finally { connection.disconnect(); }
            }
            throw new IOException("音乐请求未完成");
        } finally { PRIVATE_REQUEST.remove(); }
    }

    private static synchronized void ensureCookieIsolation() {
        CookieHandler current = CookieHandler.getDefault();
        if (!(current instanceof MusicCookieIsolation)) CookieHandler.setDefault(new MusicCookieIsolation(current));
    }

    /** Capacitor 默认装有全局 CookieHandler；仅此请求线程绕过它，其他线程保持原有行为。 */
    private static final class MusicCookieIsolation extends CookieHandler {
        private final CookieHandler delegate;
        MusicCookieIsolation(CookieHandler delegate) { this.delegate = delegate; }
        @Override public Map<String, List<String>> get(URI uri, Map<String, List<String>> requestHeaders) throws IOException {
            return Boolean.TRUE.equals(PRIVATE_REQUEST.get()) || delegate == null ? Collections.emptyMap() : delegate.get(uri, requestHeaders);
        }
        @Override public void put(URI uri, Map<String, List<String>> responseHeaders) throws IOException {
            if (!Boolean.TRUE.equals(PRIVATE_REQUEST.get()) && delegate != null) delegate.put(uri, responseHeaders);
        }
    }
}
