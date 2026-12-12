import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// test/unit/onlineMusic/qqSessionRefresh.test.ts
// 网页版接 Serverless 后端时的续期：真的 provider 与 transport，只有 fetch 和 localStorage 是替身。

const storage = new Map<string, string>();
const HOUR = 60 * 60 * 1000;

type Backend = {
    sessionMode?: 'sealed' | 'stored';
    refresh?: (token: string) => Response | Promise<Response>;
    channels?: () => Promise<Response>;
};

// 照路径回答的后端：/login/channels 宣告会话存法，/login/status 认得会话，/login/refresh 按用例回答。
const serve = ({ sessionMode = 'sealed', refresh, channels }: Backend) => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
        const path = new URL(url, 'https://folia.example.test').pathname;
        if (path === '/api/qq/login/channels') {
            if (channels) return channels();
            return Response.json({ code: 200, data: { channels: ['qq', 'wechat'], sessionMode, configured: true } });
        }
        if (path === '/api/qq/login/status') {
            return Response.json({ code: 200, data: { profile: { uin: '10001', nick: 'fixture user' } } });
        }
        if (path === '/api/qq/login/refresh' && refresh) {
            return refresh(String((init?.headers as Record<string, string>)?.['X-QQ-Session'] ?? ''));
        }
        if (path === '/api/qq/logout') return Response.json({ code: 200 });
        return Response.json({ code: 404 }, { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
};

const refreshCalls = (fetchMock: ReturnType<typeof serve>) => fetchMock.mock.calls.filter(([url]) => String(url).includes('/login/refresh'));

// 只拨快墙上时钟，模拟 WebView 休眠时定时器没有执行。
const suspendablePage = () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    const page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    const frame = new EventTarget();
    vi.stubGlobal('document', page);
    vi.stubGlobal('window', frame);
    return { page, frame };
};

const load = async () => {
    const { qqProvider } = await import('@/services/onlineMusic/qq/qqProvider');
    const { readProviderSessionValue, writeProviderSessionValue } = await import('@/services/onlineMusic/providerStorage');
    const { refreshQqSession } = await import('@/services/onlineMusic/qq/qqSessionRefresh');
    writeProviderSessionValue('qq', 'cookie', 'qqmusic_session=old-token');
    return {
        signedIn: () => qqProvider.auth!.getLoginStatus(),
        logout: () => qqProvider.auth!.logout(),
        session: () => readProviderSessionValue('qq', 'cookie'),
        refreshQqSession,
    };
};

beforeEach(() => {
    vi.resetModules();
    storage.clear();
    vi.stubEnv('VITE_QQ_API_BASE', '/api/qq');
    vi.stubGlobal('localStorage', {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
        removeItem: (key: string) => storage.delete(key),
    });
    vi.spyOn(console, 'info').mockImplementation(() => { });
    vi.spyOn(console, 'warn').mockImplementation(() => { });
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
});

describe('QQ session refresh on a serverless backend', () => {
    it('休眠错过定时器后前台只补问一次，隔两天仍有效，进入最后六小时才换票', async () => {
        const qq = await load();
        const { page, frame } = suspendablePage();
        const start = Date.now();
        const expiresAt = start + 72 * HOUR;
        const fetchMock = serve({ refresh: () => {
            const data = Date.now() > expiresAt - 6 * HOUR
                ? { rotated: true, token: 'new-token', expiresAt: Date.now() + 72 * HOUR }
                : { rotated: false, token: 'old-token', expiresAt };
            return Response.json({ code: 200, data });
        } });
        await qq.signedIn();
        expect(refreshCalls(fetchMock)).toHaveLength(1);

        page.visibilityState = 'hidden';
        vi.setSystemTime(start + 48 * HOUR);
        page.dispatchEvent(new Event('visibilitychange'));
        frame.dispatchEvent(new Event('focus'));
        await vi.advanceTimersByTimeAsync(0);
        expect(refreshCalls(fetchMock)).toHaveLength(1);

        page.visibilityState = 'visible';
        page.dispatchEvent(new Event('visibilitychange'));
        frame.dispatchEvent(new Event('focus'));
        await vi.advanceTimersByTimeAsync(0);
        expect(refreshCalls(fetchMock)).toHaveLength(2);
        expect(qq.session()).toBe('qqmusic_session=old-token');

        vi.setSystemTime(start + 66 * HOUR);
        frame.dispatchEvent(new Event('focus'));
        await vi.advanceTimersByTimeAsync(0);
        expect(refreshCalls(fetchMock)).toHaveLength(3);
        expect(qq.session()).toBe('qqmusic_session=old-token');

        // 恰好剩六小时还不能续，刚进入窗口又回到前台时不应被一小时间隔挡住。
        vi.setSystemTime(start + 66 * HOUR + 1000);
        page.dispatchEvent(new Event('visibilitychange'));
        await vi.waitFor(() => expect(qq.session()).toBe('qqmusic_session=new-token'));
        frame.dispatchEvent(new Event('focus'));
        await qq.signedIn();
        expect(refreshCalls(fetchMock)).toHaveLength(4);
        await qq.logout();
        expect(vi.getTimerCount()).toBe(0);
    });

    it('休眠前未完成的请求不阻塞下一轮，恢复时与临近的旧定时器不重复请求', async () => {
        const qq = await load();
        const { frame } = suspendablePage();
        let answer: ((response: Response) => void) | undefined;
        const fetchMock = serve({ refresh: () => answer
            ? Response.json({ code: 200, data: { rotated: false } })
            : new Promise<Response>(resolve => { answer = resolve; }) });
        await qq.signedIn();
        const pending = qq.refreshQqSession();
        await vi.advanceTimersByTimeAsync(HOUR - 1000);
        vi.setSystemTime(Date.now() + 2 * HOUR);
        frame.dispatchEvent(new Event('focus'));
        await vi.advanceTimersByTimeAsync(1000);
        expect(refreshCalls(fetchMock)).toHaveLength(2);
        answer!(Response.json({ code: 200, data: { rotated: true, token: 'late' } }));
        await pending;
        expect(qq.session()).toBe('qqmusic_session=old-token');
        await qq.logout();
    });

    it('退出换号不等上次续期，旧响应也不能替换新会话或释放其请求', async () => {
        const qq = await load();
        const { frame } = suspendablePage();
        const answers: Array<(response: Response) => void> = [];
        const fetchMock = serve({ refresh: () => new Promise<Response>(resolve => answers.push(resolve)) });
        const { writeProviderSessionValue } = await import('@/services/onlineMusic/providerStorage');
        await qq.signedIn();
        const first = qq.refreshQqSession();
        await qq.logout();
        vi.setSystemTime(Date.now() + 2 * HOUR);
        frame.dispatchEvent(new Event('focus'));
        writeProviderSessionValue('qq', 'cookie', 'qqmusic_session=another-account');
        await qq.signedIn();
        expect(refreshCalls(fetchMock)).toHaveLength(2);
        const second = qq.refreshQqSession();
        answers[0](Response.json({ code: 200, data: { rotated: true, token: 'late' } }));
        await first;
        expect(qq.session()).toBe('qqmusic_session=another-account');
        expect(qq.refreshQqSession()).toBe(second);
        answers[1](Response.json({ code: 200, data: { rotated: true, token: 'renewed' } }));
        await second;
        expect(qq.session()).toBe('qqmusic_session=renewed');
        await qq.logout();
    });

    it('停用时撤下前台监听，未完成的续期不得写回或触发新请求', async () => {
        const qq = await load();
        const { page, frame } = suspendablePage();
        let answer: (response: Response) => void = () => { };
        const fetchMock = serve({ refresh: () => new Promise<Response>(resolve => { answer = resolve; }) });
        const { useOnlineProviderAccountStore } = await import('@/stores/useOnlineProviderAccountStore');
        await qq.signedIn();
        const pending = qq.refreshQqSession();
        useOnlineProviderAccountStore.setState({ disabledProviders: ['qq'] });
        answer(Response.json({ code: 200, data: { rotated: true, token: 'late' } }));
        await pending;
        vi.setSystemTime(Date.now() + 2 * HOUR);
        page.dispatchEvent(new Event('visibilitychange'));
        frame.dispatchEvent(new Event('focus'));
        await vi.advanceTimersByTimeAsync(0);
        expect(qq.session()).toBe('qqmusic_session=old-token');
        expect(refreshCalls(fetchMock)).toHaveLength(1);
        expect(vi.getTimerCount()).toBe(0);
    });

    it('keeps the new token when the backend hands one out, sending the old one as a POST in the header', async () => {
        const fetchMock = serve({ refresh: () => Response.json({ code: 200, data: { token: 'new-token', rotated: true, expiresAt: 1 } }) });
        const qq = await load();

        await qq.signedIn();

        await vi.waitFor(() => expect(qq.session()).toBe('qqmusic_session=new-token'));
        const [[, init]] = refreshCalls(fetchMock);
        expect(init?.method).toBe('POST');
        expect((init?.headers as Record<string, string>)['X-QQ-Session']).toBe('old-token');
    });

    it('does nothing when the backend keeps the token', async () => {
        const fetchMock = serve({ refresh: () => Response.json({ code: 200, data: { token: 'old-token', rotated: false, expiresAt: 1 } }) });
        const qq = await load();

        await qq.signedIn();

        await vi.waitFor(() => expect(refreshCalls(fetchMock)).toHaveLength(1));
        expect(qq.session()).toBe('qqmusic_session=old-token');
    });

    it('asks a backend that keeps its sessions itself (desktop, Docker) once an hour too, keeping the token', async () => {
        // stored 后端只在离到期不到 6 小时、又有请求进来时续：Folia 开着就每小时给它一个请求。
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
        const fetchMock = serve({ sessionMode: 'stored', refresh: () => Response.json({ code: 200, data: { token: 'old-token', rotated: false } }) });
        const qq = await load();

        await qq.signedIn();
        await vi.waitFor(() => expect(refreshCalls(fetchMock)).toHaveLength(1));
        expect(vi.getTimerCount()).toBe(1);

        await vi.advanceTimersByTimeAsync(HOUR);
        await vi.waitFor(() => expect(refreshCalls(fetchMock)).toHaveLength(2));
        expect(qq.session()).toBe('qqmusic_session=old-token');
    });

    it('does not put a token back over a session that changed while it was asked', async () => {
        let answer: (response: Response) => void = () => { };
        const fetchMock = serve({ refresh: () => new Promise<Response>(resolve => { answer = resolve; }) });
        const qq = await load();
        const { writeProviderSessionValue } = await import('@/services/onlineMusic/providerStorage');
        const { noteQqBackendDeclaration } = await import('@/services/onlineMusic/qq/qqBackendDeclaration');
        noteQqBackendDeclaration({ sessionMode: 'sealed' });

        const asked = qq.refreshQqSession();
        await vi.waitFor(() => expect(refreshCalls(fetchMock)).toHaveLength(1));
        writeProviderSessionValue('qq', 'cookie', 'qqmusic_session=another-account');
        answer(Response.json({ code: 200, data: { token: 'new-token', rotated: true } }));
        await asked;

        expect(qq.session()).toBe('qqmusic_session=another-account');
    });

    it('asks once an hour while signed in, not again on every read, and stops on logout', async () => {
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
        const fetchMock = serve({ refresh: () => Response.json({ code: 200, data: { token: 'old-token', rotated: false } }) });
        const qq = await load();

        await qq.signedIn();
        await vi.waitFor(() => expect(refreshCalls(fetchMock)).toHaveLength(1));
        // 回到窗口又读一次账号，一小时内不再问，等后台请求发出后再数。
        await qq.signedIn();
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(refreshCalls(fetchMock)).toHaveLength(1);

        await vi.advanceTimersByTimeAsync(HOUR);
        await vi.waitFor(() => expect(refreshCalls(fetchMock)).toHaveLength(2));

        await qq.logout();
        // 退出时就停掉定时器，不等下一次到点时自己发现会话没了。
        expect(vi.getTimerCount()).toBe(0);
        await vi.advanceTimersByTimeAsync(3 * HOUR);
        expect(refreshCalls(fetchMock)).toHaveLength(2);
    });

    it('登录有效时不等扫码通道返回即可续期', async () => {
        const fetchMock = serve({
            channels: () => new Promise<Response>(() => { }),
            refresh: () => Response.json({ code: 200, data: { token: 'new-token', rotated: true } }),
        });
        const qq = await load();
        await qq.signedIn();
        await vi.waitFor(() => expect(qq.session()).toBe('qqmusic_session=new-token'));
        expect(refreshCalls(fetchMock)).toHaveLength(1);
        await qq.logout();
    });

    it('已登录的来源停用后立即取消续期任务，不清会话', async () => {
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
        const fetchMock = serve({ refresh: () => Response.json({ code: 200, data: { rotated: false } }) });
        const qq = await load();
        const { useOnlineProviderAccountStore } = await import('@/stores/useOnlineProviderAccountStore');
        await qq.signedIn();
        await vi.waitFor(() => expect(refreshCalls(fetchMock)).toHaveLength(1));
        expect(vi.getTimerCount()).toBe(1);
        useOnlineProviderAccountStore.setState({ disabledProviders: ['qq'] });
        expect(vi.getTimerCount()).toBe(0);
        await vi.advanceTimersByTimeAsync(HOUR);
        expect(refreshCalls(fetchMock)).toHaveLength(1);
        expect(qq.session()).toBe('qqmusic_session=old-token');
    });

    it('停用音源后迟到的登录检查不能重启续期，原会话仍保留', async () => {
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
        const fetchMock = serve({});
        const qq = await load();
        const { useOnlineProviderAccountStore } = await import('@/stores/useOnlineProviderAccountStore');
        useOnlineProviderAccountStore.setState({ disabledProviders: ['qq'] });
        await qq.signedIn();
        await vi.advanceTimersByTimeAsync(HOUR);
        expect(refreshCalls(fetchMock)).toHaveLength(0);
        expect(vi.getTimerCount()).toBe(0);
        expect(qq.session()).toBe('qqmusic_session=old-token');
    });

    it('asks and starts the timer while the session mode is not known yet', async () => {
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
        const fetchMock = serve({ refresh: () => Response.json({ code: 200, data: { token: 'old-token', rotated: false } }) });
        await load();
        const { keepQqSessionFresh } = await import('@/services/onlineMusic/qq/qqSessionRefresh');

        // 通道探测失败了，会话存法还不知道：存法不影响要不要问，照样问、照样起定时器。
        keepQqSessionFresh();
        expect(vi.getTimerCount()).toBe(1);
        await vi.waitFor(() => expect(refreshCalls(fetchMock)).toHaveLength(1));

        await vi.advanceTimersByTimeAsync(HOUR);
        await vi.waitFor(() => expect(refreshCalls(fetchMock)).toHaveLength(2));
    });

    it('stops asking an older backend without the route', async () => {
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
        const fetchMock = serve({});
        const qq = await load();

        await qq.signedIn();
        await vi.waitFor(() => expect(refreshCalls(fetchMock)).toHaveLength(1));
        await vi.advanceTimersByTimeAsync(3 * HOUR);

        expect(refreshCalls(fetchMock)).toHaveLength(1);
        expect(qq.session()).toBe('qqmusic_session=old-token');
    });

    it('keeps the old token after a failed refresh and tries again an hour later', async () => {
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
        const fetchMock = serve({ refresh: () => Response.json({ code: 502, errorKey: 'network.unknown' }, { status: 502 }) });
        const qq = await load();

        await qq.signedIn();
        await vi.waitFor(() => expect(refreshCalls(fetchMock)).toHaveLength(1));
        expect(qq.session()).toBe('qqmusic_session=old-token');

        await vi.advanceTimersByTimeAsync(HOUR);
        await vi.waitFor(() => expect(refreshCalls(fetchMock)).toHaveLength(2));
    });
});
