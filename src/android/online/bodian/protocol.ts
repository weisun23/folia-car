import { BodianError, createBodianApi } from 'bodian-music-api';
import type { BodianApi, BodianOperation, BodianParams, BodianResult, BodianSession, BodianSessionStore } from 'bodian-music-api';
import { createBodianRequestFactory } from './requestFactory';

// 只在原生私有 WebView 中执行，根页面不能导入或获得协议票据。
interface ProtocolState {
    deviceId: string | null;
    session: BodianSession | null;
    revision: number;
}

interface ProtocolNative {
    readState(provider: string): string;
    writeState(provider: string, stateJson: string): string;
}

function readState(native: ProtocolNative): ProtocolState {
    const state = JSON.parse(native.readState('bodian')) as ProtocolState;
    if (!state || !Number.isSafeInteger(state.revision) || state.revision < 0
        || (state.deviceId !== null && !/^[a-f0-9]{32}$/.test(state.deviceId))) {
        throw new BodianError('unavailable', 'Bodian private state is invalid');
    }
    return state;
}

/** 使用 Keystore 宿主同步保存会话；revision 每次读取原生权威值以拦截迟到登录。 */
export function createAndroidBodianProtocol(fetcher: typeof fetch): BodianApi {
    const native = (globalThis as typeof globalThis & { FoliaProtocolNative?: ProtocolNative }).FoliaProtocolNative;
    if (!native) throw new BodianError('unavailable', 'Bodian private host is unavailable');
    const persist = (state: ProtocolState) => {
        if (native.writeState('bodian', JSON.stringify(state))) {
            throw new BodianError('unavailable', 'Bodian secure session storage is unavailable');
        }
    };
    let initial = readState(native);
    if (!initial.deviceId) {
        const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
        const deviceId = Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
        persist({ ...initial, deviceId, revision: initial.revision + 1 });
        initial = readState(native);
    }
    let lineage = 0;
    let accountId = initial.session?.uid ?? null;
    const currentState = () => {
        const state = readState(native);
        const currentId = state.session?.uid ?? null;
        // 同步原生外部账号切换；同账号的票据续期不使公开目录结果失效。
        if (currentId !== accountId) { lineage++; accountId = currentId; }
        return state;
    };
    const sessions: BodianSessionStore = {
        get revision() { return currentState().revision; },
        get() { return currentState().session; },
        set(session) {
            const state = currentState();
            persist({ ...state, session, revision: state.revision + 1 });
            if (session.uid !== accountId) lineage++;
            accountId = session.uid;
        },
        clear() {
            const state = currentState();
            persist({ ...state, session: null, revision: state.revision + 1 });
            // 即使原先匿名，显式退出也终止这一代尚未完成的公开请求。
            lineage++;
            accountId = null;
        },
    };
    const api = createBodianApi({ deviceId: initial.deviceId!, sessions, requestFactory: createBodianRequestFactory(fetcher) });
    return {
        async request<T = unknown>(operation: BodianOperation, params: BodianParams = {}): Promise<BodianResult<T>> {
            const startedState = currentState();
            const generation = lineage;
            const result = await api.request<T>(operation, params);
            const completedState = currentState();
            // 只允许二维码确认自身的一次合法会话写入；key/create/status 均须遵守退出代际。
            const confirmed = result.ok && operation === 'login_qr_check'
                && (result.data as { state?: string } | null)?.state === 'confirmed'
                && completedState.session !== null && completedState.revision === startedState.revision + 1
                && (lineage === generation || lineage === generation + 1);
            // 仅拦截旧账号的成功数据；原包错误不携带业务数据，保留其鉴权、权限和网络原因。
            if (result.ok && operation !== 'logout' && !confirmed && generation !== lineage) {
                const key = operation === 'login_qr_key' ? (result.data as { key?: string } | null)?.key : null;
                // 原包在 key 的 HTTP 返回后才登记 revision，必须删除迟到 key，防止旧流程重新签入。
                if (typeof key === 'string') await api.request('login_qr_cancel', { key });
                return { ok: false, error: { code: 'auth-required', message: 'Bodian request belongs to a stale account' } };
            }
            return result;
        },
    };
}
