import { createQishuiApi, createQishuiDeviceId, isAccountId, isQishuiDeviceId } from 'qishui-music-api';
import type { QishuiApi, QishuiBridgeResult, QishuiOperation, QishuiParams, QishuiSession, QishuiSessionStore } from 'qishui-music-api';

// 仅在原生私有协议上下文使用；根页面只能调用公开操作，不能导入或读取会话。
interface QishuiNativeState {
    deviceId: string | null;
    session: QishuiSession | null;
    revision: number;
}
interface QishuiProtocolNative {
    readState(provider: 'qishui'): string;
    writeState(provider: 'qishui', json: string): string;
}
const isSession = (value: QishuiSession): boolean => value.version === 1 && isQishuiDeviceId(value.deviceId)
    && isAccountId(value.userId) && value.user?.id === value.userId && typeof value.user.nickname === 'string'
    && typeof value.openId === 'string' && value.openId.length <= 16384
    && ['ticket', 'guardKey', 'guardCert', 'guardTsSign', 'accessCode'].every(key => {
        const field = value[key as keyof QishuiSession];
        return typeof field === 'string' && field.length > 0 && field.length <= 16384;
    }) && Number.isFinite(value.expiresAt);

/** 所有读写同步经过 Keystore 边界，持久化失败时不保留内存明文回退。 */
export function createAndroidQishuiSessions(): QishuiSessionStore & { readonly lineage: number } {
    const native = (globalThis as unknown as { FoliaProtocolNative: QishuiProtocolNative }).FoliaProtocolNative;
    // 账号代际独立于凭据 revision：同账号正常续期不应使目录读取失效。
    let lineage = 0;
    const read = (): QishuiNativeState => {
        try {
            const value = JSON.parse(native.readState('qishui')) as QishuiNativeState;
            if (!value || !Number.isSafeInteger(value.revision) || value.revision < 0
                || (value.deviceId !== null && !isQishuiDeviceId(value.deviceId))
                || (value.session !== null && (!value.session || !isSession(value.session)))) throw new Error();
            return value;
        } catch { throw new Error('Qishui secure session could not be read'); }
    };
    const write = (value: QishuiNativeState): void => {
        try {
            if (native.writeState('qishui', JSON.stringify(value)) !== '') throw new Error();
        } catch { throw new Error('Qishui secure session could not be saved'); }
    };
    const initial = read();
    if (!initial.deviceId) write({ ...initial, deviceId: createQishuiDeviceId(), revision: initial.revision + 1 });
    return {
        get lineage() { return lineage; },
        get deviceId() { return read().deviceId!; },
        get revision() { return read().revision; },
        get() { return read().session; },
        set(session) {
            const value = { ...session, version: 1 as const };
            if (!isSession(value)) throw new Error('Invalid Qishui session');
            const state = read();
            write({ ...state, session: value, revision: state.revision + 1 });
            if (state.session?.userId !== value.userId) lineage++;
        },
        clear() {
            // 每次退出都废弃在途结果；即使安全存储删除失败，也不能交付退出前的读取。
            lineage++;
            const state = read();
            write({ ...state, session: null, revision: state.revision + 1 });
        },
    };
}

/** 复用锁定原包的完整协议及安全结果契约，不向根页面返回私钥或账号票据。 */
export function createAndroidQishuiProtocol(fetcher: typeof fetch): QishuiApi {
    const sessions = createAndroidQishuiSessions();
    const api = createQishuiApi({ deviceId: sessions.deviceId, sessions,
        fetch: (url, options = {}) => fetcher(url, { ...options, credentials: 'omit' }),
        log: message => console.info(message), warn: message => console.warn(message),
    });
    return {
        async request<T>(operation: QishuiOperation, params: QishuiParams = {}): Promise<QishuiBridgeResult<T>> {
            const lineage = sessions.lineage;
            const result = await api.request<T>(operation, params);
            // 只隔离迟到的成功数据；原包失败没有账号数据，保留其鉴权原因与诊断字段。
            // 认证由原包自己的 QR/revision 守卫处理，允许其合法写入当前账号。
            if (result.ok && operation !== 'logout' && !operation.startsWith('login_') && lineage !== sessions.lineage) {
                return { ok: false, error: { code: 'unavailable', message: 'Qishui account changed during the request' } };
            }
            return result;
        },
    };
}
