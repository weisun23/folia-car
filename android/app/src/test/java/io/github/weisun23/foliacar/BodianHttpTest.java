package io.github.weisun23.foliacar;

import org.junit.Test;
import java.net.ServerSocket;
import java.net.Socket;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import static org.junit.Assert.*;

/** 通过真实本地 TCP 服务确认成熟客户端在网络上保留 GET 方法和原始正文。 */
public class BodianHttpTest {
    @Test public void sendsGetBodyAndPreservesRepeatedHeadersAndCompressedBytes() throws Exception {
        try (ServerSocket server = new ServerSocket(0)) {
            CompletableFuture<String> captured = new CompletableFuture<>();
            Thread responder = new Thread(() -> {
                try (Socket socket = server.accept()) {
                    InputStream input = socket.getInputStream();
                    java.io.ByteArrayOutputStream received = new java.io.ByteArrayOutputStream();
                    int value;
                    while ((value = input.read()) != -1) {
                        received.write(value);
                        if (received.toString(StandardCharsets.UTF_8.name()).endsWith("\r\n\r\n")) break;
                    }
                    String headers = received.toString(StandardCharsets.UTF_8.name());
                    int length = Integer.parseInt(headers.split("(?i)Content-Length: ")[1].split("\r\n")[0]);
                    byte[] body = new byte[length];
                    for (int offset = 0; offset < length;) offset += input.read(body, offset, length - offset);
                    captured.complete(headers + new String(body, StandardCharsets.UTF_8));
                    socket.getOutputStream().write(("HTTP/1.1 200 OK\r\nContent-Length: 4\r\nContent-Encoding: gzip\r\n"
                            + "X-Ticket: one\r\nX-Ticket: two\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
                    socket.getOutputStream().write(new byte[]{31, (byte) 139, 0, 1});
                } catch (Exception exception) { captured.completeExceptionally(exception); }
            });
            responder.setDaemon(true);
            responder.start();
            byte[] body = "{\"ids\":[\"123\"]}".getBytes(StandardCharsets.UTF_8);
            MusicHttp.Response response = BodianHttp.request("http://127.0.0.1:" + server.getLocalPort() + "/echo", "GET",
                    java.util.Collections.singletonMap("Content-Type", "application/json"), body);
            String request = captured.get(5, java.util.concurrent.TimeUnit.SECONDS);
            assertTrue(request.startsWith("GET /echo HTTP/1.1\r\n"));
            assertTrue(request.endsWith(new String(body, StandardCharsets.UTF_8)));
            assertArrayEquals(new byte[]{31, (byte) 139, 0, 1}, response.data);
            assertEquals(java.util.Arrays.asList("one", "two"), response.headers.get("x-ticket"));
        }
    }
}
