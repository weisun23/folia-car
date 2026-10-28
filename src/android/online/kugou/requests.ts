import { OnlineProviderError } from '../../../types/onlineMusic';
import { readProviderSessionValue, writeProviderSessionValue, removeProviderSessionValue } from '../../../services/onlineMusic/providerStorage';
import { cookiePairs, mergeCookies } from '../sessionCookies';

// 酷狗 Android 接入保留官方概念版设备注册与用户凭据。
type MusicAnswer = { status: number; body: any; cookie?: string[] };
const sessionCookie = () => readProviderSessionValue('kugou', 'cookie') ?? '';
let kugouRegistration: Promise<any> | null = null;

/** 酷狗设备身份与用户凭据延续使用官方 provider 存储键。 */
export const requestAndroidKugou = async (operation: string, params: Record<string, unknown>, retryVerification = true): Promise<any> => {
    if (operation === 'logout') {
        for (const name of ['token', 'userid', 'cookie', 'dfid']) removeProviderSessionValue('kugou', name);
        console.info('[AndroidMusic] 已清除酷狗本机会话');
        return { code: 200 };
    }
    if (operation !== 'register_dev' && !readProviderSessionValue('kugou', 'dfid') && !cookiePairs(sessionCookie()).get('dfid')) {
        kugouRegistration ??= requestAndroidKugou('register_dev', {}).finally(() => { kugouRegistration = null; });
        await kugouRegistration;
        if (!readProviderSessionValue('kugou', 'dfid') && !cookiePairs(sessionCookie()).get('dfid')) throw new OnlineProviderError('invalid-response', '酷狗设备注册未返回 dfid', 'kugou');
    }
    const pairs = cookiePairs(sessionCookie());
    for (const name of ['token', 'userid', 'dfid']) { const value = readProviderSessionValue('kugou', name); if (value) pairs.set(name, value); }
    const cookie = [...pairs].map(([name, value]) => `${name}=${value}`).join('; ');
    const apis = await import('virtual:android-music-apis');
    let answer: MusicAnswer;
    try { answer = await apis.requestKugou(operation, { ...params, cookie }); }
    catch (error) {
        const detail = error as { status?: number; body?: { error_code?: number; errcode?: number; msg?: unknown } };
        const errorCode = detail?.body?.error_code ?? detail?.body?.errcode;
        if (retryVerification && operation !== 'register_dev' && errorCode === 20028) {
            const retained = cookiePairs(sessionCookie());
            retained.delete('dfid');
            writeProviderSessionValue('kugou', 'cookie', [...retained].map(([name, value]) => `${name}=${value}`).join('; '));
            removeProviderSessionValue('kugou', 'dfid');
            console.info('[AndroidMusic] 酷狗要求重新验证设备，注册后重试一次', { operation });
            await requestAndroidKugou('register_dev', {});
            return requestAndroidKugou(operation, params, false);
        }
        throw new OnlineProviderError([401, 403].includes(detail?.status ?? 0) || errorCode === 152 ? 'auth-required' : 'network', `酷狗接口失败：${operation}（${detail?.status ?? 'network'}）`, 'kugou', error, detail?.status);
    }
    if (answer.cookie?.length) writeProviderSessionValue('kugou', 'cookie', mergeCookies(cookie, answer.cookie));
    const payload = answer.body?.data ?? answer.body;
    for (const name of ['token', 'userid', 'dfid']) if (payload?.[name]) writeProviderSessionValue('kugou', name, String(payload[name]));
    return answer.body;
};
