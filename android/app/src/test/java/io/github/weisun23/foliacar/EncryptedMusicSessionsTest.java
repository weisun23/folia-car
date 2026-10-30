package io.github.weisun23.foliacar;

import org.junit.Test;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import static org.junit.Assert.*;

/** 会话存储必须认证加密，损坏、跨平台或明文输入均不能降级读取。 */
public class EncryptedMusicSessionsTest {
    @Test public void revisionRequiresExactlyOneMonotonicStepAndNeverOverflows() {
        assertTrue(EncryptedMusicSessions.isNextRevision(0, 1));
        assertTrue(EncryptedMusicSessions.isNextRevision(20, 21));
        assertFalse(EncryptedMusicSessions.isNextRevision(20, 20));
        assertFalse(EncryptedMusicSessions.isNextRevision(20, 22));
        assertFalse(EncryptedMusicSessions.isNextRevision(Long.MAX_VALUE, Long.MIN_VALUE));
    }

    @Test public void encryptedStateRoundTripsWithoutPlaintextAndUsesFreshIv() throws Exception {
        SecretKey key = KeyGenerator.getInstance("AES").generateKey();
        String state = "{\"session\":{\"ticket\":\"private-ticket\"}}";
        byte[] first = EncryptedMusicSessions.encrypt(key, "qishui", state);
        byte[] second = EncryptedMusicSessions.encrypt(key, "qishui", state);
        assertFalse(new String(first, StandardCharsets.UTF_8).contains("private-ticket"));
        assertFalse(java.util.Arrays.equals(first, second));
        assertEquals(state, EncryptedMusicSessions.decrypt(key, "qishui", first));
        try { EncryptedMusicSessions.decrypt(key, "bodian", first); fail("跨平台不能读取会话"); }
        catch (Exception expected) { assertNotNull(expected); }
    }

    @Test public void plaintextAndTamperedCiphertextAreRejected() throws Exception {
        SecretKey key = KeyGenerator.getInstance("AES").generateKey();
        byte[] encrypted = EncryptedMusicSessions.encrypt(key, "bodian", "secret");
        encrypted[encrypted.length - 1] ^= 1;
        for (byte[] value : new byte[][]{"secret".getBytes(StandardCharsets.UTF_8), "{\"session\":\"secret\"}".getBytes(StandardCharsets.UTF_8), encrypted}) {
            try { EncryptedMusicSessions.decrypt(key, "bodian", value); fail("损坏会话必须失败且无明文回退"); }
            catch (Exception expected) { assertNotNull(expected); }
        }
    }
}
