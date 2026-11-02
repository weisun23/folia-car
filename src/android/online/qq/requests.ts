// QQ 官方 serverless 处理器在 APK 内执行，每台安装使用持久化独立密钥。
const qqSecret = (): string => {
    const key = 'folia_android_music:qq_sealing_key';
    let value = localStorage.getItem(key);
    if (!value) { value = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join(''); localStorage.setItem(key, value); }
    return value;
};

/** SDK 的音频地址仍为 HTTP；只升级已核验的精确 CDN，保留签名原串并维持车机明文限制。 */
export const normalizeQqNativeAudioSource = (source: string): string => {
    const host = /^http:\/\/((?:sjy6|dl|isure)\.stream\.qqmusic\.qq\.com)\//i.exec(source)?.[1];
    if (!host) return source;
    console.info('[AndroidAudio] 已将音频 CDN 来源升级为 HTTPS', { host });
    return source.replace(/^http:/i, 'https:');
};

/** QQ serverless 在本机执行；每台安装持久化独立密钥，封装的登录会话仍走原 transport 的 Cookie。 */
export const requestAndroidQq = async (path: string, query: URLSearchParams, init: RequestInit): Promise<Response> => {
    if (!/^\/[\w/%.\-]+$/.test(path) || path.includes('..')) throw new Error('不支持的 QQ 接口路由');
    const apis = await import('virtual:android-music-apis');
    return apis.requestQq(new Request(`https://folia-android.invalid${path}?${query}`, init), { QQ_SESSION_SECRET: qqSecret() });
};
