// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { omni } from '@/services/onlineMusic/omni';
import { useOnlineProviderAccountStore } from '@/stores/useOnlineProviderAccountStore';
import { getOnlineMusicProvider } from '@/services/onlineMusic/providerRegistry';

// 只用合成账户验证停用边界，不访问平台网络。
afterEach(() => {
    useOnlineProviderAccountStore.setState(useOnlineProviderAccountStore.getInitialState());
    localStorage.clear();
    vi.restoreAllMocks();
});

describe('车机音源控制', () => {
    it('停用的来源不参与启动、查找或搜索，重启保留选择，重启用后原账户仍可见', async () => {
        const store = useOnlineProviderAccountStore.getState();
        store.setActiveProviderId('netease');
        store.updateAccount('qq', { likedSongIds: [123], user: { id: 17, nickname: '测试' } });
        const provider = getOnlineMusicProvider('qq')!;
        const read = vi.spyOn(provider.auth!, 'getLoginStatus');
        const version = omni.getProviderRegistryVersion();
        expect(omni.setProviderEnabled('qq', false)).toBe(true);
        expect(omni.getProviderRegistryVersion()).toBeGreaterThan(version);
        expect(omni.getProviderSummaries().some(source => source.providerId === 'qq')).toBe(false);
        expect(omni.getProviderSettings().find(source => source.providerId === 'qq')?.enabled).toBe(false);
        expect(getOnlineMusicProvider('qq')).toBeNull();
        await expect(omni.searchProviderSongs('qq', '样本', { limit: 1, offset: 0 })).rejects.toBeDefined();
        expect(read).not.toHaveBeenCalled();
        expect(JSON.parse(localStorage.getItem('android_disabled_providers')!)).toEqual(['qq']);
        expect(omni.setProviderEnabled('qq', true)).toBe(true);
        expect(omni.getProviderSummaries().find(source => source.providerId === 'qq')?.user?.id).toBe(17);
        expect(useOnlineProviderAccountStore.getState().accounts.qq.likedSongIds).toEqual([123]);
    });
    it('不能意外停用当前来源，也不能用未知名称写入设置', () => {
        useOnlineProviderAccountStore.getState().setActiveProviderId('qq');
        expect(omni.setProviderEnabled('qq', false)).toBe(false);
        expect(omni.setProviderEnabled('missing', false)).toBe(false);
        expect(omni.getActiveProviderSummary()?.providerId).toBe('qq');
        expect(localStorage.getItem('android_disabled_providers')).toBeNull();
    });
});
