package io.github.weisun23.foliacar;

import org.junit.Test;
import static org.junit.Assert.*;

/** 桥接缓存不接受路径穿越或无限大的分块。 */
public class AudioFilesTest {
    @Test public void fileIdCannotEscapeDedicatedCacheDirectory() {
        assertFalse(AudioFiles.isSafeId("../private"));
        assertFalse(AudioFiles.isSafeId("a/b"));
        assertFalse(AudioFiles.isSafeId(""));
        assertTrue(AudioFiles.isSafeId("a2c4-uuid_123"));
    }

    @Test public void chunkBudgetIncludesExistingTemporaryAudio() {
        assertFalse(AudioFiles.fitsBudget(256 * 1024L, AudioFiles.LIMIT, 1));
        assertFalse(AudioFiles.fitsBudget(0, 0, 256 * 1024 + 1));
        assertTrue(AudioFiles.fitsBudget(0, AudioFiles.LIMIT - 1, 1));
    }
}
