package io.github.weisun23.foliacar;

import org.junit.Test;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import static org.junit.Assert.*;

/** AI配置沿用认证加密，密钥绑定原始站点且禁止损坏密文和明文降级。 */
public class EncryptedAiSettingsTest {
    @Test public void encryptedSettingsRoundTripWithoutPlaintextAndUseFreshIv() throws Exception {
        SecretKey key = KeyGenerator.getInstance("AES").generateKey();
        String settings = "{\"OPENAI_API_KEY\":\"dummy-key\",\"OPENAI_API_MODEL\":\"dummy-model\"}";
        byte[] first = EncryptedAiSettings.encrypt(key, settings);
        byte[] second = EncryptedAiSettings.encrypt(key, settings);
        assertFalse(new String(first, StandardCharsets.UTF_8).contains("dummy-key"));
        assertFalse(java.util.Arrays.equals(first, second));
        assertEquals(settings, EncryptedAiSettings.decrypt(key, first));
    }

    @Test public void damagedCiphertextAndWrongKeysCannotBeRead() throws Exception {
        SecretKey key = KeyGenerator.getInstance("AES").generateKey();
        byte[] damaged = EncryptedAiSettings.encrypt(key, "dummy-key");
        damaged[damaged.length - 1] ^= 1;
        for (byte[] value : new byte[][] { "dummy-key".getBytes(StandardCharsets.UTF_8), damaged }) {
            try { EncryptedAiSettings.decrypt(key, value); fail("明文或损坏密文不得降级读取"); }
            catch (Exception expected) { assertNotNull(expected); }
        }
        try {
            EncryptedAiSettings.decrypt(KeyGenerator.getInstance("AES").generateKey(), EncryptedAiSettings.encrypt(key, "dummy-key"));
            fail("不同密钥不得读取配置");
        } catch (Exception expected) { assertNotNull(expected); }
    }

    @Test public void endpointBindingIncludesSchemeHostAndPort() throws Exception {
        assertEquals("https://ai.example", EncryptedAiSettings.origin("https://AI.example:443/v1/chat/completions"));
        assertEquals("https://ai.example:8443", EncryptedAiSettings.origin("https://ai.example:8443/v1"));
        assertEquals("http://ai.example", EncryptedAiSettings.origin("http://ai.example:80/v1"));
        assertNotEquals(EncryptedAiSettings.origin("https://ai.example"), EncryptedAiSettings.origin("http://ai.example"));
        assertNotEquals(EncryptedAiSettings.origin("https://ai.example"), EncryptedAiSettings.origin("https://ai.example.evil"));
        for (String url : new String[] { "file:///etc/passwd", "https://user:secret@ai.example/v1", "not a url" }) {
            try { EncryptedAiSettings.origin(url); fail("无效URL不得携带密钥"); }
            catch (Exception expected) { assertNotNull(expected); }
        }
    }
}
