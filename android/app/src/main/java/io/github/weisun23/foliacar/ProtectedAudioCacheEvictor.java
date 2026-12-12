package io.github.weisun23.foliacar;

import androidx.media3.datasource.cache.Cache;
import androidx.media3.datasource.cache.CacheEvictor;
import androidx.media3.datasource.cache.CacheSpan;
import androidx.media3.datasource.DataSink;
import androidx.media3.datasource.DataSpec;
import androidx.media3.common.C;
import androidx.media3.common.util.UnstableApi;
import android.util.Log;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** 活动歌曲缓存不得被容量淘汰，预算不足时关闭后续写入而非删除当前音频。 */
@UnstableApi
final class ProtectedAudioCacheEvictor implements CacheEvictor {
    /** 与 nativeSongCacheKey 对齐，只认带平台、歌曲和音质的在线键，绝不从 URL 推断来源。 */
    private static final Pattern ONLINE_AUDIO = Pattern.compile("audio_(online:([a-zA-Z0-9_-]+):\\S+):(standard|high|ultra|lossless|hires)");
    private final long maxBytes;
    private final TreeSet<CacheSpan> spans = new TreeSet<>((left, right) -> {
        int order = Long.compare(left.lastTouchTimestamp, right.lastTouchTimestamp);
        return order == 0 ? left.compareTo(right) : order;
    });
    private Set<String> protectedKeys = Collections.emptySet();
    private long currentBytes;
    private long reservedBytes;

    ProtectedAudioCacheEvictor(long maxBytes) { this.maxBytes = maxBytes; }

    void setProtectedKeys(Cache cache, Set<String> keys) {
        synchronized (cache) { protectedKeys = new HashSet<>(keys); evictToFit(cache, 0); }
    }

    /** 只统计 Media3 已提交的分片，未下载完的歌曲按实际字节数计入。 */
    Map<String, Long> providerBytes(Cache cache) {
        Map<String, Long> bytes = new HashMap<>();
        synchronized (cache) {
            for (CacheSpan span : spans) {
                Matcher match = ONLINE_AUDIO.matcher(span.key);
                if (match.matches()) bytes.merge(match.group(2), span.length, Long::sum);
            }
        }
        return bytes;
    }

    /** 只向网页返回所选平台的歌曲标识，过滤文件路径、签名地址和其他平台。 */
    static String providerSongKey(String key, String providerId) {
        Matcher match = ONLINE_AUDIO.matcher(key);
        return match.matches() && match.group(2).equals(providerId) ? match.group(1) : null;
    }

    /** 清理选中平台的非活动资源，返回删除的键以同步移除离线地址映射。 */
    Set<String> clearProvider(Cache cache, String providerId, Set<String> activeSongs) {
        if (!providerId.matches("[a-zA-Z0-9_-]+")) throw new IllegalArgumentException("音乐平台标识无效");
        Set<String> removed = new HashSet<>();
        for (String key : cache.getKeys()) {
            String song = providerSongKey(key, providerId);
            if (song == null || activeSongs.contains(song)) continue;
            synchronized (cache) {
                if (protectedKeys.contains(key)) continue;
                cache.removeResource(key);
                removed.add(key);
            }
        }
        return removed;
    }

    boolean reserve(Cache cache, long bytes) {
        synchronized (cache) {
            if (bytes < 0 || bytes > maxBytes || !evictToFit(cache, bytes)) return false;
            reservedBytes += bytes;
            return true;
        }
    }

    void releaseReserved(long bytes) {
        if (bytes < 0 || bytes > reservedBytes) throw new IllegalStateException("缓存写入预算释放不匹配");
        reservedBytes -= bytes;
    }

    DataSink createDataSink(Cache cache) { return new LimitedSink(cache); }

    @Override public boolean requiresCacheSpanTouches() { return true; }
    @Override public void onCacheInitialized() { }
    @Override public void onStartFile(Cache cache, String key, long position, long length) { }
    @Override public void onSpanAdded(Cache cache, CacheSpan span) {
        if (spans.add(span)) currentBytes += span.length;
        evictToFit(cache, 0);
    }
    @Override public void onSpanRemoved(Cache cache, CacheSpan span) {
        if (spans.remove(span)) currentBytes -= span.length;
    }
    @Override public void onSpanTouched(Cache cache, CacheSpan oldSpan, CacheSpan newSpan) {
        onSpanRemoved(cache, oldSpan);
        onSpanAdded(cache, newSpan);
    }

    private boolean evictToFit(Cache cache, long incomingBytes) {
        while (currentBytes + reservedBytes > maxBytes - incomingBytes) {
            CacheSpan candidate = null;
            for (CacheSpan span : spans) if (!protectedKeys.contains(span.key)) { candidate = span; break; }
            if (candidate == null) return false;
            cache.removeSpan(candidate);
        }
        return true;
    }

    /** 逐块预留尚未提交的字节；活动项占满预算后只关闭缓存写入，不中断上游声音。 */
    private final class LimitedSink implements DataSink {
        private static final long FRAGMENT_BYTES = 2 * 1024 * 1024;
        private final Cache cache;
        private DataSpec dataSpec;
        private File file;
        private FileOutputStream output;
        private long position;
        private long fragmentBytes;
        private boolean bypass;

        LimitedSink(Cache cache) { this.cache = cache; }

        @Override public void open(DataSpec requested) throws IOException {
            close();
            dataSpec = requested;
            position = requested.position;
            bypass = requested.length == C.LENGTH_UNSET && requested.isFlagSet(DataSpec.FLAG_DONT_CACHE_IF_LENGTH_UNKNOWN);
        }

        @Override public void write(byte[] buffer, int offset, int length) throws IOException {
            if (bypass) return;
            if (dataSpec == null || dataSpec.key == null) throw new IOException("缓存写入请求缺少资源键");
            int written = 0;
            while (written < length) {
                int amount = (int) Math.min(length - written, FRAGMENT_BYTES - fragmentBytes);
                synchronized (cache) {
                    if (!reserve(cache, amount)) {
                        closeFile();
                        bypass = true;
                        Log.i("FoliaPlayback", String.format(Locale.ROOT, "活动音频缓存已满，后续仅流播 limitBytes=%d", maxBytes));
                        return;
                    }
                    fragmentBytes += amount;
                    try {
                        if (output == null) {
                            long remaining = dataSpec.length == C.LENGTH_UNSET ? FRAGMENT_BYTES
                                    : Math.min(FRAGMENT_BYTES, dataSpec.length - (position - dataSpec.position));
                            file = cache.startFile(dataSpec.key, position, remaining);
                            output = new FileOutputStream(file);
                        }
                        output.write(buffer, offset + written, amount);
                        position += amount;
                        written += amount;
                        if (fragmentBytes == FRAGMENT_BYTES) closeFile();
                    } catch (IOException exception) { abortFile(); throw exception; }
                }
            }
        }

        @Override public void close() throws IOException {
            synchronized (cache) { closeFile(); dataSpec = null; }
        }

        private void closeFile() throws IOException {
            if (output == null) return;
            File completed = file;
            FileOutputStream closing = output;
            long length = fragmentBytes;
            output = null;
            file = null;
            fragmentBytes = 0;
            boolean released = false;
            try {
                closing.close();
                releaseReserved(length);
                released = true;
                cache.commitFile(completed, length);
            } catch (IOException exception) {
                if (!released) releaseReserved(length);
                if (completed != null && !completed.delete()) Log.w("FoliaPlayback", "无法删除写入失败的缓存片段");
                throw exception;
            }
        }

        private void abortFile() {
            if (output != null) try { output.close(); } catch (IOException ignored) { }
            output = null;
            if (file != null && !file.delete()) Log.w("FoliaPlayback", "无法删除未完成缓存片段");
            file = null;
            releaseReserved(fragmentBytes);
            fragmentBytes = 0;
        }
    }
}
