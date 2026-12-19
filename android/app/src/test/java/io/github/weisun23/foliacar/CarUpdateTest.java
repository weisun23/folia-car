package io.github.weisun23.foliacar;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.net.URI;
import org.junit.Test;

/** 以合成文件检查更新包边界、地址限制和 Android 版本判断，不触发真实安装。 */
public class CarUpdateTest {
    private static final String VERSION = "0.7.23-car.38";
    private static final String PACKAGE = "io.github.weisun23.foliacar";
    private static final String ABC_HASH = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
    private final CarUpdate update = new CarUpdate(VERSION, 3, ABC_HASH);

    @Test public void requiresMatchingNewerPackageAndVersion() {
        assertTrue(update.matches(PACKAGE, 37, PACKAGE, 38, VERSION));
        assertFalse(update.matches(PACKAGE, 38, PACKAGE, 38, VERSION));
        assertFalse(update.matches(PACKAGE, 39, PACKAGE, 38, VERSION));
        assertFalse(update.matches(PACKAGE, 37, "different.package", 38, VERSION));
        assertFalse(update.matches(PACKAGE, 37, PACKAGE, 39, VERSION));
        assertFalse(update.matches(PACKAGE, 37, PACKAGE, 38, "0.7.23-car.37"));
    }

    @Test public void rejectsPathsAndUnboundedFiles() {
        for (String version : new String[]{null, "v0.7.23-car.38", "../" + VERSION, VERSION + "?other", "0.1.2-car.0"}) {
            assertThrows(IllegalArgumentException.class, () -> new CarUpdate(version, 3, ABC_HASH));
        }
        assertThrows(IllegalArgumentException.class, () -> new CarUpdate(VERSION, 0, ABC_HASH));
        assertThrows(IllegalArgumentException.class, () -> new CarUpdate(VERSION, Integer.MAX_VALUE, ABC_HASH));
        assertThrows(IllegalArgumentException.class, () -> new CarUpdate(VERSION, 3, "no hash"));
    }

    @Test public void acceptsOnlySecureGitHubAssetRedirects() {
        assertTrue(CarUpdate.allowedRedirect(URI.create("https://release-assets.githubusercontent.com/asset?a=1")));
        assertTrue(CarUpdate.allowedRedirect(URI.create("https://objects.githubusercontent.com:443/file")));
        for (String url : new String[]{"http://release-assets.githubusercontent.com/x", "https://objects.githubusercontent.com.example.org/",
                "https://objects.githubusercontent.com:8443/", "https://other@objects.githubusercontent.com/", "https://localhost/"}) {
            assertFalse(CarUpdate.allowedRedirect(URI.create(url)));
        }
    }

    @Test public void checksDownloadedAndCachedBytes() throws Exception {
        byte[] bytes = {'a', 'b', 'c'};
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        update.copyVerified(new ByteArrayInputStream(bytes), output, null);
        assertArrayEquals(bytes, output.toByteArray());
        update.copyVerified(new ByteArrayInputStream(output.toByteArray()), null, null);
        for (String invalid : new String[]{"a", "abd", "abcd"}) {
            assertThrows(IllegalArgumentException.class, () ->
                    update.copyVerified(new ByteArrayInputStream(invalid.getBytes(java.nio.charset.StandardCharsets.UTF_8)), null, null));
        }
    }
}
