import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/android/nativeBridge', () => ({ isAndroidCar: () => true }));
import { generateThemeFromLyrics, isLyricSegmentationAiAvailable, isMissingAiApiKeyError, requestLyricSegmentation } from '../../../src/services/aiText';

// 没有配套 AI 服务时，安装包必须如实告知，而非请求不存在的本地 serverless 路由。
afterEach(() => vi.unstubAllGlobals());
describe('Android 未配置外部 AI 服务', () => {
    it('主题生成给出已有界面可识别的配置提示，不发送无效请求', async () => {
        vi.stubGlobal('window', {});
        const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'no local AI backend' }), { status: 404 }));
        vi.stubGlobal('fetch', fetch);
        const error = await generateThemeFromLyrics('歌词').catch(value => value);
        expect(isMissingAiApiKeyError(error)).toBe(true);
        expect(fetch).not.toHaveBeenCalled();
    });
    it('不自动发起无法完成的 AI 分词，保留已有本地分词路径', async () => {
        vi.stubGlobal('window', {});
        const fetch = vi.fn().mockResolvedValue(new Response('{}', { status: 404 }));
        vi.stubGlobal('fetch', fetch);
        expect(isLyricSegmentationAiAvailable()).toBe(false);
        await expect(requestLyricSegmentation(['歌词'])).rejects.toThrow(/API key not configured/);
        expect(fetch).not.toHaveBeenCalled();
    });
});
