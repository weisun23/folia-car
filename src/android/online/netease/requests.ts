import { readProviderSessionValue, writeProviderSessionValue } from '../../../services/onlineMusic/providerStorage';
import { mergeCookies } from '../sessionCookies';

// 网易 Android 接入只适配官方 API 路由与登录 Cookie。
type MusicAnswer = { status: number; body: any; cookie?: string[] };
const sessionCookie = () => readProviderSessionValue('netease', 'cookie', ['netease_cookie']) ?? '';
const bodyResponse = (answer: MusicAnswer): Response => new Response(JSON.stringify(answer.body), { status: answer.status >= 100 && answer.status <= 599 ? answer.status : 502, headers: { 'Content-Type': 'application/json' } });

/** 把原有网易路由交给 APK 内官方模块；不先解析 API base，也不转发到公共后端。 */
export const requestAndroidNetease = async (endpoint: string): Promise<Response> => {
    if (!endpoint.startsWith('/') || endpoint.includes('..')) throw new Error('不支持的网易接口路由');
    const url = new URL(endpoint, 'https://music.163.com');
    if (!/^\/[\w/]+$/.test(url.pathname)) throw new Error('不支持的网易接口路由');
    const params: Record<string, unknown> = Object.fromEntries(url.searchParams);
    params.cookie = params.cookie || sessionCookie();
    const apis = await import('virtual:android-music-apis');
    let answer: MusicAnswer;
    try { answer = await apis.requestNetease(url.pathname, params); }
    catch (error) {
        if (!error || typeof error !== 'object' || !('status' in error) || !('body' in error)) throw error;
        answer = error as MusicAnswer;
    }
    // 扫码确认才替换用户登录态；普通接口的设备 Cookie 不覆盖 MUSIC_U。
    if (url.pathname === '/login/qr/check' && Number(answer.body?.code) === 803 && answer.cookie?.length) {
        const cookie = mergeCookies(sessionCookie(), answer.cookie);
        writeProviderSessionValue('netease', 'cookie', cookie);
        answer.body = { ...answer.body, cookie };
        console.info('[AndroidMusic] 网易扫码确认，已保存会话');
    }
    return bodyResponse(answer);
};
