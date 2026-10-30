import { afterEach, describe, expect, it, vi } from 'vitest';
import { getQishuiAvailability, requestQishui } from '../../../src/services/onlineMusic/qishui/qishuiTransport';

// 根页面只能传公开操作给原生宿主，不能接触协议私钥或会话。
const native = vi.hoisted(() => ({ android: false, requestPlatformMusic: vi.fn() }));
vi.mock('../../../src/android/nativeBridge', () => ({ isAndroidCar: () => native.android, FoliaCar: native }));
afterEach(() => { native.android = false; vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe('汽水 Android 分派', () => {
    it('Android 通过私有协议宿主公开边界请求', async () => {
        native.android = true;
        vi.stubGlobal('window', {});
        native.requestPlatformMusic.mockResolvedValue({ ok: true, data: { items: [] } });
        expect(getQishuiAvailability()).toEqual({ configured: true });
        expect(await requestQishui('search', { query: 'test' })).toEqual({ items: [] });
        expect(native.requestPlatformMusic).toHaveBeenCalledWith({ provider: 'qishui', operation: 'search', params: { query: 'test' } });
    });
    it('保留 Electron 通路与普通浏览器不可用状态', async () => {
        const desktop = vi.fn(async () => ({ ok: true, data: null }));
        vi.stubGlobal('window', { electron: { qishuiRequest: desktop } });
        await requestQishui('login_status');
        expect(desktop).toHaveBeenCalledWith('login_status', {});
        vi.stubGlobal('window', {});
        expect(getQishuiAvailability()).toEqual({ configured: false, reason: 'runtime-unavailable' });
        await expect(requestQishui('login_status')).rejects.toMatchObject({ code: 'unavailable' });
    });
    it('原样保留安全错误阶段和上游错误码', async () => {
        native.android = true;
        vi.stubGlobal('window', {});
        native.requestPlatformMusic.mockResolvedValue({ ok: false, error: { code: 'auth-required', message: 'Rejected', stage: 'ticket', upstreamCode: '10007' } });
        await expect(requestQishui('login_qr_check', { key: 'a'.repeat(32) })).rejects.toMatchObject({ code: 'auth-required', stage: 'ticket', upstreamCode: '10007' });
    });
});
