package io.github.weisun23.foliacar;

import androidx.media3.common.C;
import androidx.media3.common.PlaybackException;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DataSourceException;
import androidx.media3.datasource.HttpDataSource;
import org.junit.Test;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.lang.reflect.Proxy;
import static org.junit.Assert.*;

/** 用合成响应验证进入 Media3 缓存前的读取结果，不连接真实音乐平台。 */
public class FoliaPlaybackServiceTest {
    @Test public void earlyEofReportsNetworkFailureBeforeCacheCanShortenTheSong() throws IOException {
        DataSource source = response(200, 8, 3);
        byte[] buffer = new byte[8];
        assertEquals(8, source.open(null));
        assertEquals(3, source.read(buffer, 0, buffer.length));
        DataSourceException error = assertThrows(DataSourceException.class, () -> source.read(buffer, 0, buffer.length));
        assertEquals(PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED, error.reason);
        source.close();
    }

    @Test public void completeAndUnknownLengthStreamsAcceptNormalEofAfterSeveralReads() throws IOException {
        byte[] buffer = new byte[2];
        for (long length : new long[]{3, C.LENGTH_UNSET}) {
            DataSource source = response(200, length, 3);
            assertEquals(length, source.open(null));
            assertEquals(2, source.read(buffer, 0, buffer.length));
            assertEquals(1, source.read(buffer, 0, buffer.length));
            assertEquals(C.RESULT_END_OF_INPUT, source.read(buffer, 0, buffer.length));
            source.close();
        }
    }

    @Test public void cancelledReadDoesNotCarryRemainingBytesIntoReopenedRange() throws IOException {
        DataSource source = response(206, 4, 4);
        byte[] buffer = new byte[4];
        source.open(null);
        assertEquals(2, source.read(buffer, 0, 2));
        source.close();
        source.open(null);
        assertEquals(4, source.read(buffer, 0, buffer.length));
        assertEquals(C.RESULT_END_OF_INPUT, source.read(buffer, 0, buffer.length));
        source.close();
    }

    @Test public void acceptedRangeAtFileEndIsNotANetworkFailure() throws IOException {
        DataSource source = response(416, 4, 0);
        source.open(null);
        assertEquals(C.RESULT_END_OF_INPUT, source.read(new byte[4], 0, 4));
        source.close();
    }

    /** JVM 不构造 Android URI，替身只提供 open 返回值、响应码和实际字节。 */
    private static DataSource response(int status, long length, int available) {
        ByteArrayInputStream bytes = new ByteArrayInputStream(new byte[available]);
        HttpDataSource upstream = (HttpDataSource) Proxy.newProxyInstance(HttpDataSource.class.getClassLoader(),
                new Class<?>[]{HttpDataSource.class}, (proxy, method, arguments) -> {
                    switch (method.getName()) {
                        case "open": bytes.reset(); return length;
                        case "getResponseCode": return status;
                        case "read": return bytes.read((byte[]) arguments[0], (int) arguments[1], (int) arguments[2]);
                        case "close": return null;
                        default: throw new AssertionError("未预期的 HTTP 调用 " + method.getName());
                    }
                });
        return new FoliaPlaybackService.CheckedHttpSource(upstream);
    }
}
