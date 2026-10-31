package io.github.weisun23.foliacar;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import com.getcapacitor.JSObject;
import org.json.JSONObject;
import java.net.URI;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Locale;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** 沿用音乐会话的Keystore AES-GCM方案，AI配置独立存储；没有明文降级路径。 */
final class EncryptedAiSettings {
    private static final String KEY_ALIAS = "folia.private.ai.v1";
    private static final int MAX_STATE_BYTES = 128 * 1024;
    private static final String[] PUBLIC_KEYS = { "AI_PROVIDER", "AI_PROVIDER_PRESET", "OPENAI_API_URL", "OPENAI_API_MODEL",
            "GEMINI_API_MODEL", "OPENAI_API_TEMPERATURE", "OPENAI_API_STREAM", "USE_SYSTEM_PROXY_FOR_AI" };
    private final SharedPreferences preferences;

    EncryptedAiSettings(Context context) {
        preferences = context.getSharedPreferences("folia.private.ai", Context.MODE_PRIVATE);
    }

    /** 渲染层只能读取配置和密钥存在标记。 */
    synchronized JSObject publicSettings() throws Exception { return publicView(read()); }

    /** 整份设置加密后同步落盘，地址和新密钥绑定在同一次提交中。 */
    synchronized JSObject save(JSONObject patch, String clearKey) throws Exception {
        JSONObject next = merge(read(), patch, clearKey);
        String plaintext = next.toString();
        if (plaintext.getBytes(StandardCharsets.UTF_8).length > MAX_STATE_BYTES) throw new IllegalArgumentException("AI配置过长");
        String envelope = "v1:" + Base64.encodeToString(encrypt(key(), plaintext), Base64.NO_WRAP);
        if (!preferences.edit().putString("settings", envelope).commit()) throw new IllegalStateException("AI配置保存失败");
        return publicView(next);
    }

    /** 已存密钥只在原生请求发出前读取；草稿值只服务本次请求，不保存。 */
    synchronized String requestKey(String keyName, String url, String draft) throws Exception {
        return selectKey(read(), keyName, url, draft);
    }

    private JSONObject read() throws Exception {
        String encoded = preferences.getString("settings", null);
        if (encoded == null) return new JSONObject();
        if (!encoded.startsWith("v1:") || encoded.length() > MAX_STATE_BYTES * 2) throw new IllegalArgumentException("AI密文格式无效");
        return new JSONObject(decrypt(key(), Base64.decode(encoded.substring(3), Base64.NO_WRAP)));
    }

    /** 合并时仅接受既有表单字段，空白草稿保留密钥，清除必须明确指定。 */
    static JSONObject merge(JSONObject current, JSONObject patch, String clearKey) throws Exception {
        JSONObject next = new JSONObject(current.toString());
        for (String name : PUBLIC_KEYS) if (patch.has(name)) next.put(name, patch.get(name));
        for (String name : new String[] { "GEMINI_API_KEY", "OPENAI_API_KEY" }) {
            String draft = patch.optString(name, "").trim();
            if (!draft.isEmpty()) {
                next.put(name, draft);
                if ("OPENAI_API_KEY".equals(name)) next.put("OPENAI_API_KEY_ENDPOINT", origin(next.optString("OPENAI_API_URL", "")));
            }
        }
        if (clearKey != null) {
            requireKeyName(clearKey);
            next.remove(clearKey);
            if ("OPENAI_API_KEY".equals(clearKey)) next.remove("OPENAI_API_KEY_ENDPOINT");
        }
        return next;
    }

    static JSObject publicView(JSONObject saved) throws Exception {
        JSObject result = new JSObject();
        for (String name : PUBLIC_KEYS) if (saved.has(name)) result.put(name, saved.get(name));
        result.put("AI_API_KEYS_CONFIGURED", new JSObject().put("GEMINI_API_KEY", !saved.optString("GEMINI_API_KEY").isEmpty())
                .put("OPENAI_API_KEY", !saved.optString("OPENAI_API_KEY").isEmpty()));
        result.put("OPENAI_API_KEY_ENDPOINT", saved.opt("OPENAI_API_KEY_ENDPOINT"));
        return result;
    }

    static String selectKey(JSONObject saved, String keyName, String url, String draft) throws Exception {
        requireKeyName(keyName);
        String targetOrigin = origin(url);
        if ("GEMINI_API_KEY".equals(keyName) && !"https://generativelanguage.googleapis.com".equals(targetOrigin)) {
            throw new IllegalArgumentException("Gemini地址无效");
        }
        if (draft != null && !draft.trim().isEmpty()) return draft.trim();
        if ("OPENAI_API_KEY".equals(keyName) && !targetOrigin.equals(saved.optString("OPENAI_API_KEY_ENDPOINT"))) {
            throw new IllegalArgumentException("AI密钥与地址不匹配");
        }
        String key = saved.optString(keyName, "");
        if (key.isEmpty()) throw new IllegalArgumentException("API key not configured for Android");
        return key;
    }

    private static void requireKeyName(String name) {
        if (!"GEMINI_API_KEY".equals(name) && !"OPENAI_API_KEY".equals(name)) throw new IllegalArgumentException("AI密钥名称无效");
    }

    static String origin(String url) throws Exception {
        URI uri = new URI(url == null || url.trim().isEmpty() ? "https://api.openai.com" : url.trim());
        String scheme = uri.getScheme();
        if (!("https".equalsIgnoreCase(scheme) || "http".equalsIgnoreCase(scheme)) || uri.getHost() == null || uri.getRawUserInfo() != null) {
            throw new IllegalArgumentException("AI地址无效");
        }
        int port = uri.getPort();
        boolean defaultPort = ("https".equalsIgnoreCase(scheme) && port == 443) || ("http".equalsIgnoreCase(scheme) && port == 80);
        return scheme.toLowerCase(Locale.ROOT) + "://" + uri.getHost().toLowerCase(Locale.ROOT) + (port < 0 || defaultPort ? "" : ":" + port);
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

    /** 固定用途参与认证；密文损坏或换密钥必须失败，禁止回退明文。 */
    static byte[] encrypt(SecretKey key, String plaintext) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key);
        cipher.updateAAD("folia.ai.settings.v1".getBytes(StandardCharsets.UTF_8));
        byte[] encrypted = cipher.doFinal(plaintext.getBytes(StandardCharsets.UTF_8));
        return ByteBuffer.allocate(12 + encrypted.length).put(cipher.getIV()).put(encrypted).array();
    }

    static String decrypt(SecretKey key, byte[] packed) throws Exception {
        if (packed.length < 28) throw new IllegalArgumentException("AI密文格式无效");
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, packed, 0, 12));
        cipher.updateAAD("folia.ai.settings.v1".getBytes(StandardCharsets.UTF_8));
        return new String(cipher.doFinal(packed, 12, packed.length - 12), StandardCharsets.UTF_8);
    }
}
