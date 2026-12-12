package io.github.weisun23.foliacar;

import androidx.media3.datasource.cache.Cache;
import androidx.media3.datasource.cache.CacheSpan;
import org.junit.Test;
import java.io.File;
import java.lang.reflect.Proxy;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import static org.junit.Assert.*;

/** 使用真正的 Media3 CacheSpan 约束活动保护及并发写入预算。 */
public class ProtectedAudioCacheEvictorTest {
    @Test public void capacityEvictsIdleSpanAndPreservesCurrentAndNext() {
        ProtectedAudioCacheEvictor evictor = new ProtectedAudioCacheEvictor(100);
        List<CacheSpan> stored = new ArrayList<>();
        Cache cache = cache(evictor, stored);
        evictor.setProtectedKeys(cache, new HashSet<>(Arrays.asList("current", "next")));
        CacheSpan current = add(evictor, cache, stored, "current", 60, 1);
        CacheSpan next = add(evictor, cache, stored, "next", 20, 2);
        CacheSpan idle = add(evictor, cache, stored, "idle", 20, 3);
        assertTrue(evictor.reserve(cache, 20));
        assertTrue(stored.contains(current));
        assertTrue(stored.contains(next));
        assertFalse(stored.contains(idle));
    }

    @Test public void fullProtectedSongRejectsNewCacheBytesWithoutDeletingEarlierSpan() {
        ProtectedAudioCacheEvictor evictor = new ProtectedAudioCacheEvictor(100);
        List<CacheSpan> stored = new ArrayList<>();
        Cache cache = cache(evictor, stored);
        evictor.setProtectedKeys(cache, new HashSet<>(Arrays.asList("current")));
        CacheSpan earlier = add(evictor, cache, stored, "current", 100, 1);
        assertFalse(evictor.reserve(cache, 1));
        assertEquals(Arrays.asList(earlier), stored);
    }

    @Test public void inFlightWritesCountTowardBudgetBeforeSpanCommit() {
        ProtectedAudioCacheEvictor evictor = new ProtectedAudioCacheEvictor(100);
        Cache cache = cache(evictor, new ArrayList<>());
        assertTrue(evictor.reserve(cache, 60));
        assertFalse(evictor.reserve(cache, 50));
        evictor.releaseReserved(60);
        assertTrue(evictor.reserve(cache, 100));
    }

    /** 同一首歌的多段及不同音质按落盘字节累加，当前、预备、其他来源和不明键都不得误删。 */
    @Test public void onlyClearsInactiveResourcesOfTheSelectedProvider() {
        ProtectedAudioCacheEvictor evictor = new ProtectedAudioCacheEvictor(1000);
        List<CacheSpan> stored = new ArrayList<>();
        Cache cache = cache(evictor, stored);
        String active = "audio_online:one:1:high";
        String next = "audio_online:one:2:high";
        String idle = "audio_online:one:3:high";
        String lossless = "audio_online:one:3:lossless";
        add(evictor, cache, stored, active, 10, 1);
        add(evictor, cache, stored, next, 15, 2);
        add(evictor, cache, stored, idle, 20, 3);
        CacheSpan fragment = new CacheSpan(idle, 80, 25, 4, new File("fragment"));
        stored.add(fragment);
        evictor.onSpanAdded(cache, fragment);
        add(evictor, cache, stored, lossless, 30, 5);
        add(evictor, cache, stored, "audio_online:one-more:3:high", 35, 6);
        add(evictor, cache, stored, "audio_local:one:3:high", 40, 7);
        add(evictor, cache, stored, "audio_online:one:3", 45, 8);
        add(evictor, cache, stored, "https://example.invalid/audio_online:one:3:high", 50, 9);
        evictor.setProtectedKeys(cache, Set.of(active));
        assertEquals(Map.of("one", 100L, "one-more", 35L), evictor.providerBytes(cache));
        assertEquals("online:one:2", ProtectedAudioCacheEvictor.providerSongKey(next, "one"));
        assertNull(ProtectedAudioCacheEvictor.providerSongKey(next, "two"));
        assertThrows(IllegalArgumentException.class, () -> evictor.clearProvider(cache, "", Set.of()));
        assertThrows(IllegalArgumentException.class, () -> evictor.clearProvider(cache, "one:3", Set.of()));
        assertEquals(Set.of(idle, lossless), evictor.clearProvider(cache, "one", Set.of("online:one:2")));
        assertEquals(Map.of("one", 25L, "one-more", 35L), evictor.providerBytes(cache));
        assertEquals(6, stored.size());
    }

    private static CacheSpan add(ProtectedAudioCacheEvictor evictor, Cache cache, List<CacheSpan> stored,
            String key, long length, long touched) {
        CacheSpan span = new CacheSpan(key, 0, length, touched, new File(key));
        stored.add(span);
        evictor.onSpanAdded(cache, span);
        return span;
    }

    private static Cache cache(ProtectedAudioCacheEvictor evictor, List<CacheSpan> stored) {
        // Cache 仅提供磁盘边界；淘汰选择和保留判断全部执行真实生产 evictor。
        return (Cache) Proxy.newProxyInstance(Cache.class.getClassLoader(), new Class<?>[]{Cache.class},
                (proxy, method, arguments) -> {
                    if (method.getName().equals("getKeys")) {
                        Set<String> keys = new HashSet<>();
                        for (CacheSpan span : stored) keys.add(span.key);
                        return keys;
                    }
                    if (method.getName().equals("removeResource")) {
                        for (CacheSpan span : new ArrayList<>(stored)) {
                            if (span.key.equals(arguments[0])) ((Cache) proxy).removeSpan(span);
                        }
                        return null;
                    }
                    if (method.getName().equals("removeSpan")) {
                        CacheSpan span = (CacheSpan) arguments[0];
                        stored.remove(span);
                        evictor.onSpanRemoved((Cache) proxy, span);
                        return null;
                    }
                    throw new AssertionError("未预期的缓存调用：" + method.getName());
                });
    }
}
