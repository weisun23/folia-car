// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CarUpdateRow, { selectCarUpdate } from '@/android/CarUpdateRow';

// 用公开 Release 格式的合成样本验证选择、手动下载和系统安装确认。测试不触发真实网络和安装器。
const native = vi.hoisted(() => ({
    downloadCarUpdate: vi.fn(), installCarUpdate: vi.fn(), addListener: vi.fn(), remove: vi.fn(),
}));
vi.mock('@/android/nativeBridge', () => ({ FoliaCar: native, isAndroidCar: () => true }));
vi.mock('react-i18next', async original => ({
    ...await original<object>(), useTranslation: () => ({ t: (key: string) => key }),
}));
const sha256 = 'a'.repeat(64);
const release = (code: number) => {
    const version = '0.7.23-car.' + code;
    const name = 'Folia-Car-' + version + '-debug.apk';
    return {
        tag_name: 'v' + version, name: '更新说明', prerelease: true, draft: false,
        assets: [{ name, size: 123456, digest: 'sha256:' + sha256, state: 'uploaded',
            browser_download_url: 'https://github.com/weisun23/folia-car/releases/download/v' + version + '/' + name }],
    };
};

describe('车机版更新来源', () => {
    it('按 Android 版本号选最高可用车机包，包含预发布，忽略桌面版本和草稿', () => {
        const data = [release(9), { ...release(120), draft: true }, { tag_name: 'v1.0.0' }, release(100), release(99)];
        expect(selectCarUpdate(data, 37)).toEqual({
            file: { version: '0.7.23-car.100', sha256, size: 123456 }, title: '更新说明', prerelease: true,
        });
        expect(selectCarUpdate(data, 100)).toBeNull();
        expect(selectCarUpdate(data, 101)).toBeNull();
        expect(selectCarUpdate([{ ...release(42), prerelease: false }], 41)?.file.version).toBe('0.7.23-car.42');
    });
    it.each([{ size: 0 }, { size: 200000000 }, { digest: null }, { digest: 'sha256:x' }, { state: 'new' },
        { name: 'unrelated.apk' }, { browser_download_url: 'https://example.org/car.apk' }])(
        '拒绝异常资产 %o', invalid => {
            const r = release(38);
            expect(() => selectCarUpdate([{ ...r, assets: [{ ...r.assets[0], ...invalid }] }, release(37)], 37)).toThrow();
        },
    );
    it('空结果和响应异常不能误报已经是最新版', () => {
        for (const value of [[], {}, null, [{ tag_name: 'v0.8.1' }]]) expect(() => selectCarUpdate(value, 37)).toThrow();
    });
});

let root: Root;
const mount = () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    act(() => root.render(React.createElement(CarUpdateRow, {
        option: { id: 'carUpdate', labelKey: 'car.updateTitle', group: { id: 'carSettings', titleKey: 'car.settings' } },
        versionName: '0.7.23-car.37', versionCode: 37,
    })));
    return host;
};
afterEach(() => {
    if (root) act(() => root.unmount());
    document.body.replaceChildren();
    vi.unstubAllGlobals();
    vi.resetAllMocks();
});
describe('手动更新', () => {
    it('进入设置不联网，检查不会下载，下载不会安装，允许安装后可回到页面再次确认', async () => {
        const request = vi.fn().mockResolvedValue({ ok: true, json: async () => [release(38)] });
        vi.stubGlobal('fetch', request);
        native.addListener.mockResolvedValue({ remove: native.remove });
        native.downloadCarUpdate.mockResolvedValue({});
        native.installCarUpdate.mockResolvedValueOnce({ permissionRequired: true }).mockResolvedValue({ permissionRequired: false });
        const host = mount();
        const press = async (name: string) => {
            const button = Array.from(host.querySelectorAll('button')).find(b => b.textContent === 'car.' + name);
            expect(button).toBeDefined();
            await act(async () => { button!.click(); });
        };
        expect(request).not.toHaveBeenCalled();
        await press('updateCheck');
        expect(request).toHaveBeenCalledTimes(1);
        expect(request.mock.calls[0][0]).toMatch(/^https:\/\/api.github.com\/repos\/weisun23\/folia-car\/releases\?/);
        expect(native.downloadCarUpdate).not.toHaveBeenCalled();
        await press('updateDownload');
        expect(native.downloadCarUpdate).toHaveBeenCalledWith({ version: '0.7.23-car.38', size: 123456, sha256 });
        expect(native.installCarUpdate).not.toHaveBeenCalled();
        expect(native.remove).toHaveBeenCalledOnce();
        await press('updateInstall');
        expect(host.textContent).toContain('car.updatePermission');
        await press('updateInstall');
        expect(native.installCarUpdate).toHaveBeenCalledTimes(2);
        expect(native.downloadCarUpdate).toHaveBeenCalledOnce();
        expect(host.textContent).toContain('car.updateInstaller');
    });
    it('网络异常可重试，到达最新版不触发原生下载', async () => {
        vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ ok: true, json: async () => [release(37)] }));
        const host = mount();
        const check = () => act(async () => { host.querySelector('button')!.click(); });
        await check();
        expect(host.textContent).toContain('car.updateError');
        await check();
        expect(host.textContent).toContain('car.updateLatest');
        expect(native.downloadCarUpdate).not.toHaveBeenCalled();
    });
    it('限流、下载超时和安装前文件失效均可恢复，不会自动发起安装', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({ ok: false, status: 429 })
            .mockResolvedValue({ ok: true, json: async () => [release(38)] }));
        native.addListener.mockResolvedValue({ remove: native.remove });
        native.downloadCarUpdate.mockRejectedValueOnce({ code: 'UPDATE_DOWNLOAD' }).mockResolvedValue({});
        native.installCarUpdate.mockRejectedValue({ code: 'UPDATE_INVALID' });
        const host = mount();
        const press = () => act(async () => { host.querySelector('button')!.click(); });
        await press();
        expect(host.textContent).toContain('car.updateLimited');
        await press();
        await press();
        expect(host.textContent).toContain('car.updateDownloadError');
        expect(native.installCarUpdate).not.toHaveBeenCalled();
        await press();
        expect(host.textContent).toContain('car.updateVerified');
        await press();
        expect(host.textContent).toContain('car.updateInvalid');
        expect(host.textContent).toContain('car.updateCheck');
        expect(native.remove).toHaveBeenCalledTimes(2);
    });
});
