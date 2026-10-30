import { afterEach, describe, expect, it, vi } from 'vitest';

// 验证 Android 仅通过公开业务桥分派，桌面和原包错误保持原语义。
const native = vi.hoisted(() => ({ isAndroidCar: vi.fn(() => false), requestPlatformMusic: vi.fn() }));
vi.mock('@/android/nativeBridge', () => ({ isAndroidCar: native.isAndroidCar, FoliaCar: { requestPlatformMusic: native.requestPlatformMusic } }));
import { getBodianTransportAvailability, requestBodian } from '@/services/onlineMusic/bodian/bodianTransport';

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); native.isAndroidCar.mockReturnValue(false); });

describe('波点 Android 分派', () => {
    it('通过 Native 业务桥发送操作和原参数并保留分页限额', async () => {
        native.isAndroidCar.mockReturnValue(true);
        native.requestPlatformMusic.mockResolvedValue({ ok: true, data: { resultList: [{ id: 335156864 }] } });
        expect(getBodianTransportAvailability()).toEqual({ configured: true });
        await expect(requestBodian('search', { query: '生日快乐', limit: 150 })).resolves.toEqual({ resultList: [{ id: 335156864 }] });
        expect(native.requestPlatformMusic).toHaveBeenCalledWith({ provider: 'bodian', operation: 'search', params: { query: '生日快乐', limit: 100 } });
    });

    it('保持原包试听权限错误', async () => {
        native.isAndroidCar.mockReturnValue(true);
        native.requestPlatformMusic.mockResolvedValue({ ok: false, error: { code: 'not-playable', message: 'Bodian preview is unavailable' } });
        await expect(requestBodian('audio', { id: '335156864' })).rejects.toMatchObject({ code: 'not-playable', message: 'Bodian preview is unavailable' });
    });

    it('桌面仍调用原 Electron 桥', async () => {
        const bodianRequest = vi.fn().mockResolvedValue({ ok: true, data: null });
        vi.stubGlobal('window', { electron: { bodianRequest } });
        await expect(requestBodian('login_status')).resolves.toBeNull();
        expect(bodianRequest).toHaveBeenCalledWith('login_status', {});
        expect(native.requestPlatformMusic).not.toHaveBeenCalled();
    });
});
