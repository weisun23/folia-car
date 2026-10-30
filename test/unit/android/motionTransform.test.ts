import { afterEach, describe, expect, it, vi } from 'vitest';

// 旧 Android 才补 Motion 的居中变换；现代独立 translate 仍由 CSS 负责。
const native = vi.hoisted(() => ({ isAndroidCar: vi.fn(() => true) }));
vi.mock('../../../src/android/nativeBridge', () => native);
afterEach(() => { native.isAndroidCar.mockReturnValue(true); vi.unstubAllGlobals(); });

describe('Android Motion 居中变换', () => {
    it.each(['', 'none'])('旧核生成 %j 时保留居中且不产生无效 none 函数串', async generated => {
        vi.stubGlobal('CSS', { supports: () => false });
        const { androidCenteredTransform } = await import('../../../src/android/compat/motionTransform');
        const template = androidCenteredTransform('translateX(-50%)');
        expect(template?.({}, generated)).toBe('translateX(-50%)');
    });

    it('旧核组合双轴居中和 Motion 的已有变换', async () => {
        vi.stubGlobal('CSS', { supports: () => false });
        const { androidCenteredTransform } = await import('../../../src/android/compat/motionTransform');
        const template = androidCenteredTransform('translate(-50%, -50%)');
        expect(template?.({}, 'scale(0.2) rotate(10deg)')).toBe('translate(-50%, -50%) scale(0.2) rotate(10deg)');
    });

    it('现代 Android 和 Web／Electron 不重复平移', async () => {
        vi.stubGlobal('CSS', { supports: () => true });
        const { androidCenteredTransform } = await import('../../../src/android/compat/motionTransform');
        expect(androidCenteredTransform('translateX(-50%)')).toBeUndefined();
        native.isAndroidCar.mockReturnValue(false);
        vi.stubGlobal('CSS', { supports: () => false });
        expect(androidCenteredTransform('translateX(-50%)')).toBeUndefined();
    });
});
