package io.github.weisun23.foliacar;

/** 分块桥接的路径与容量边界，避免 blob 转存扩大应用文件访问范围。 */
final class AudioFiles {
    static final long LIMIT = 256L * 1024 * 1024;
    static boolean isSafeId(String id) { return id != null && id.matches("[A-Za-z0-9_-]{1,80}"); }
    static boolean fitsBudget(long fileBytes, long totalBytes, int chunkBytes) {
        return fileBytes >= 0 && totalBytes >= 0 && chunkBytes >= 0 && chunkBytes <= 256 * 1024
                && fileBytes <= LIMIT - chunkBytes && totalBytes <= LIMIT - chunkBytes;
    }
}
