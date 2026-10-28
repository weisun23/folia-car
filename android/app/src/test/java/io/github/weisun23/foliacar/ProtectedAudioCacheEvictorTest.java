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
