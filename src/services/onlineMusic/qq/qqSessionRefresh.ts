import { OnlineProviderError } from '../../../types/onlineMusic';
import { useOnlineProviderAccountStore } from '../../../stores/useOnlineProviderAccountStore';
import { readProviderSessionValue, writeProviderSessionValue } from '../providerStorage';
import { hasQqSession, requestQq } from './qqTransport';

// src/services/onlineMusic/qq/qqSessionRefresh.ts
// 会话的续期。Serverless 的会话（sealed）就装在 token 里，大约 3 天到期；
// 后端的 `POST /login/refresh` 在离到期不到 6 小时时会换一个新 token（rotated: true），从第一次扫码算起最多续到 30 天。
// 不续的话就是 3 天左右要重扫一次。桌面版、Docker 这类 stored 后端在同一个 token 下静默续期（回答 rotated: false），
// 但只在离到期不到 6 小时、又正好有请求进来时续：那 6 小时里一个请求都没有，会话就到期被删了。所以对它也照样每小时问一次。

// 隔多久问一次。离到期 6 小时以上时后端不会去找 QQ，问一次很便宜；一小时一次足够赶上那 6 小时的窗口。
export const QQ_SESSION_REFRESH_INTERVAL_MS = 60 * 60 * 1000;

const SESSION_COOKIE_NAME = 'qqmusic_session';
// 3.3.9 的 sealedResolver 在剩余时间严格小于 6 小时时才向上游续期。
const REFRESH_WINDOW_MS = 6 * 60 * 60 * 1000;

type RefreshAttempt = { session: string; startedAt: number; windowAfter?: number; pending?: Promise<void> };

let timer: ReturnType<typeof setInterval> | null = null;
let stopWatchingSource: (() => void) | undefined;
// 退出、换号或停用后，旧请求不能再占用新会话的续期机会或写回结果。
let lastAttempt: RefreshAttempt | undefined;
// 后端没有这条路由（旧版本）：一个页面的生命周期里不会变，探到 404 就不再问。
let routeMissing = false;

const activeSession = (): string => {
    if (routeMissing || useOnlineProviderAccountStore.getState().disabledProviders?.includes('qq')) return '';
    return readProviderSessionValue('qq', 'cookie') || '';
};

const refreshOnce = async (attempt: RefreshAttempt): Promise<void> => {
    try {
        const response = await requestQq<any>('login_refresh', {}, {});
        if (lastAttempt !== attempt || activeSession() !== attempt.session) return;
        const data = response?.data;
        // 到期时间只用来判断下次回到前台是否刚进入窗口，能否续期由后端决定。
        if (Number.isFinite(data?.expiresAt)) attempt.windowAfter = data.expiresAt - REFRESH_WINDOW_MS;
        if (data?.rotated !== true) return;
        const token = typeof data.token === 'string' ? data.token.trim() : '';
        if (!token || /[;\s]/.test(token)) return;
        attempt.session = `${SESSION_COOKIE_NAME}=${token}`;
        writeProviderSessionValue('qq', 'cookie', attempt.session);
        console.info('[QQProvider] session-refresh:rotated');
    } catch (error) {
        if (lastAttempt !== attempt) return;
        if (error instanceof OnlineProviderError && error.code === 'unsupported') {
            routeMissing = true;
            stopQqSessionRefresh();
            return;
        }
        // 旧 token 照原来的到期时间还能用，这次没续上只是等下一次。401 时会话也不马上清：transport 问一次 login_status，由它说了算。
        console.warn('[QQProvider] session-refresh:failed', error);
    }
};

/** 同一会话共用本轮请求。休眠超过一个周期仍未返回的请求不再阻塞下一轮。 */
export const refreshQqSession = (): Promise<void> => {
    const session = activeSession();
    if (!session) return Promise.resolve();
    const startedAt = Date.now();
    if (lastAttempt?.session === session && lastAttempt.pending) {
        if (startedAt - lastAttempt.startedAt < QQ_SESSION_REFRESH_INTERVAL_MS) return lastAttempt.pending;
    }
    const attempt: RefreshAttempt = { session, startedAt };
    lastAttempt = attempt;
    attempt.pending = refreshOnce(attempt).finally(() => { attempt.pending = undefined; });
    return attempt.pending;
};

// WebView 休眠时定时器可能被冻结，回到前台时按实际经过的时间补问。
const onReturn = (): void => {
    if (globalThis.document?.visibilityState === 'visible') keepQqSessionFresh();
};

/**
 * 确认登录还在之后调用：距上次问超过一个间隔就马上问一次，并开始每个间隔问一次；会话没了就停。
 * 不看会话存法：sealed 与 stored 都要在到期前问到（见文件开头）；没有这条路由的旧后端第一次就探到 404，之后不再问。
 * 前台事件与账号读取都可能触发检查，共用一轮请求和计时。
 */
export const keepQqSessionFresh = (): void => {
    // 登录检查的回包可能晚于停用音源或退出登录，不能据此重启定时器。
    const session = activeSession();
    if (!session) return stopQqSessionRefresh();
    if (!timer) {
        globalThis.document?.addEventListener?.('visibilitychange', onReturn);
        globalThis.window?.addEventListener?.('focus', onReturn);
        // 仅在确有续期任务时监听开关，停用立即撤销，重新启用后由账号读取恢复。
        stopWatchingSource = useOnlineProviderAccountStore.subscribe(({ disabledProviders }) => {
            if (disabledProviders.includes('qq')) stopQqSessionRefresh();
        });
    } else {
        if (lastAttempt?.session === session) {
            const now = Date.now();
            const { startedAt, windowAfter } = lastAttempt;
            const enteredWindow = windowAfter !== undefined && startedAt <= windowAfter && now > windowAfter;
            if (!enteredWindow && now - startedAt < QQ_SESSION_REFRESH_INTERVAL_MS) return;
            console.info('[QQProvider] session-refresh:catch-up', { elapsedMs: now - startedAt, enteredWindow });
        }
        // 补问后从此刻重新计时，避免紧跟着执行休眠前排好的那一次。
        clearInterval(timer);
    }
    timer = setInterval(() => {
        if (!hasQqSession()) return stopQqSessionRefresh();
        void refreshQqSession();
    }, QQ_SESSION_REFRESH_INTERVAL_MS);
    void refreshQqSession();
};

/** 退出登录时停掉定时续期。 */
export const stopQqSessionRefresh = (): void => {
    globalThis.document?.removeEventListener?.('visibilitychange', onReturn);
    globalThis.window?.removeEventListener?.('focus', onReturn);
    stopWatchingSource?.();
    stopWatchingSource = undefined;
    if (timer) clearInterval(timer);
    timer = null;
    lastAttempt = undefined;
};

/** 测试用：模块级状态跨用例要能清掉。 */
export const resetQqSessionRefresh = (): void => {
    stopQqSessionRefresh();
    routeMissing = false;
};
