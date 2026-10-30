package io.github.weisun23.foliacar;

import org.apache.hc.client5.http.config.RequestConfig;
import org.apache.hc.client5.http.impl.classic.CloseableHttpClient;
import org.apache.hc.client5.http.impl.classic.HttpClients;
import org.apache.hc.core5.http.Header;
import org.apache.hc.core5.http.io.entity.ByteArrayEntity;
import org.apache.hc.core5.http.ContentType;
import org.apache.hc.core5.http.message.BasicClassicHttpRequest;
import org.apache.hc.core5.util.Timeout;
import java.io.IOException;
import java.net.URI;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/** 仅供已验证目标的波点协议调用，保留 GET 正文、原始压缩字节和重复响应头。 */
final class BodianHttp {
    static MusicHttp.Response request(String url, String method, Map<String, String> headers, byte[] body) throws Exception {
        if (!method.matches("GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS")) throw new IllegalArgumentException("不支持的音乐请求方法");
        if (body != null && body.length > MusicHttp.MAX_RESPONSE) throw new IOException("音乐请求正文超过字节上限");
        BasicClassicHttpRequest request = new BasicClassicHttpRequest(method, new URI(url));
        for (Map.Entry<String, String> entry : headers.entrySet()) {
            String name = entry.getKey();
            String value = entry.getValue();
            if (name.indexOf('\r') >= 0 || name.indexOf('\n') >= 0 || value.indexOf('\r') >= 0 || value.indexOf('\n') >= 0) {
                throw new IllegalArgumentException("音乐请求头无效");
            }
            if (name.equalsIgnoreCase("Host") || name.equalsIgnoreCase("Content-Length") || name.equalsIgnoreCase("Transfer-Encoding")
                    || name.equalsIgnoreCase("Cookie") || name.equalsIgnoreCase("Cookie2")) continue;
            request.setHeader(name, value);
        }
        if (body != null) request.setEntity(new ByteArrayEntity(body, (ContentType) null));
        RequestConfig config = RequestConfig.custom().setConnectTimeout(Timeout.ofSeconds(15))
                .setConnectionRequestTimeout(Timeout.ofSeconds(15)).setResponseTimeout(Timeout.ofSeconds(20)).build();
        // 自动解压会让包内 gzip 判定与响应头不一致，因此由协议包完成解压及其字节预算检查。
        try (CloseableHttpClient client = HttpClients.custom().setDefaultRequestConfig(config).disableRedirectHandling()
                .disableCookieManagement().disableContentCompression().disableAutomaticRetries().build()) {
            return client.execute(request, response -> {
                Map<String, List<String>> received = new LinkedHashMap<>();
                for (Header header : response.getHeaders()) {
                    received.computeIfAbsent(header.getName().toLowerCase(Locale.ROOT), ignored -> new ArrayList<>()).add(header.getValue());
                }
                return new MusicHttp.Response(response.getCode(), received, MusicHttp.readLimited(
                        response.getEntity() == null ? null : response.getEntity().getContent(), MusicHttp.MAX_RESPONSE), url);
            });
        }
    }
}
