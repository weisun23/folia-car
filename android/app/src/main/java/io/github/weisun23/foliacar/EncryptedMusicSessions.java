package io.github.weisun23.foliacar;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import org.json.JSONObject;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** 仅私有协议上下文读取的 Keystore AES-GCM 会话；任何失败都关闭读取，不回退明文。 */
final class EncryptedMusicSessions {
    private static final String KEY_ALIAS = "folia.private.music.v1";
    private static final int MAX_STATE = 256 * 1024;
    private final SharedPreferences preferences;

    EncryptedMusicSessions(Context context) {
        preferences = context.getSharedPreferences("folia.private.music", Context.MODE_PRIVATE);
    }

    /** 无存档时只返回初始值，不生成设备标识或协议运行环境。 */
    synchronized JSONObject read(String provider) throws Exception {
        requireProvider(provider);
        String encoded = preferences.getString(provider, null);
        return encoded == null ? new JSONObject().put("deviceId", JSONObject.NULL).put("session", JSONObject.NULL).put("revision", 0)
                : new JSONObject(decrypt(key(), provider, decodeEnvelope(encoded)));
    }

    /** 使用同步 commit，只有加密及磁盘提交均成功才允许协议包继续。 */
    synchronized void write(String provider, String stateJson) throws Exception {
        requireProvider(provider);
        if (stateJson == null || stateJson.getBytes(StandardCharsets.UTF_8).length > MAX_STATE) throw new IllegalArgumentException("会话状态超过上限");
        JSONObject next = new JSONObject(stateJson);
        JSONObject current = read(provider);
        long revision = next.optLong("revision", -1);
        if (!isNextRevision(current.optLong("revision"), revision)) {
            throw new IllegalStateException("会话版本已变化");
        }
        String deviceId = next.optString("deviceId", "");
        if (!("qishui".equals(provider) ? deviceId.matches("[0-9]{19}") : deviceId.matches("[a-f0-9]{32}"))) {
            throw new IllegalArgumentException("协议设备标识无效");
        }
        if (!next.has("session") || !(next.isNull("session") || next.opt("session") instanceof JSONObject)) {
            throw new IllegalArgumentException("会话状态无效");
        }
        String encrypted = "v1:" + Base64.encodeToString(encrypt(key(), provider, next.toString()), Base64.NO_WRAP);
        if (!preferences.edit().putString(provider, encrypted).commit()) throw new IllegalStateException("加密会话未能保存");
    }

    private SecretKey key() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (!store.containsAlias(KEY_ALIAS)) {
            KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
            return generator.generateKey();
        }
        return (SecretKey) store.getKey(KEY_ALIAS, null);
    }

    static void requireProvider(String provider) {
        if (!"qishui".equals(provider) && !"bodian".equals(provider)) throw new IllegalArgumentException("不支持的音乐平台");
    }

    static boolean isNextRevision(long current, long next) {
        return current >= 0 && current < Long.MAX_VALUE && next == current + 1;
    }

    /** 信封版本和平台名参与认证，禁止密文跨平台替换。 */
    static byte[] encrypt(SecretKey key, String provider, String plaintext) throws Exception {
        requireProvider(provider);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key);
        cipher.updateAAD(("folia.music.v1:" + provider).getBytes(StandardCharsets.UTF_8));
        byte[] encrypted = cipher.doFinal(plaintext.getBytes(StandardCharsets.UTF_8));
        return ByteBuffer.allocate(12 + encrypted.length).put(cipher.getIV()).put(encrypted).array();
    }

    private static byte[] decodeEnvelope(String encoded) {
        if (encoded == null || !encoded.startsWith("v1:") || encoded.length() > MAX_STATE * 2) throw new IllegalArgumentException("加密会话格式无效");
        return Base64.decode(encoded.substring(3), Base64.NO_WRAP);
    }

    static String decrypt(SecretKey key, String provider, byte[] packed) throws Exception {
        requireProvider(provider);
        if (packed.length < 28) throw new IllegalArgumentException("加密会话格式无效");
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, packed, 0, 12));
        cipher.updateAAD(("folia.music.v1:" + provider).getBytes(StandardCharsets.UTF_8));
        return new String(cipher.doFinal(packed, 12, packed.length - 12), StandardCharsets.UTF_8);
    }
}
