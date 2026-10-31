import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ getAiSettings: vi.fn(), saveAiSettings: vi.fn(), requestAi: vi.fn() }));
vi.mock('../../../src/android/nativeBridge', () => ({ isAndroidCar: () => true, FoliaCar: native }));
import { generateThemeFromLyrics, isLyricSegmentationAiAvailable, isMissingAiApiKeyError, requestLyricSegmentation,
    canRunAiConnectionTest, runAiConnectionTest, fetchAiModels } from '../../../src/services/aiText';
import { readAndroidAiSettings, saveAndroidAiSettings } from '../../../src/android/aiSettings';

// 原生请求替身是唯一HTTP边界；主题和分词仍运行生产请求构建、响应解析与主题偏好代码。
const settings = {
    AI_PROVIDER: 'openai', AI_PROVIDER_PRESET: 'custom', OPENAI_API_URL: 'https://ai.example/v1',
    OPENAI_API_MODEL: 'dummy-model', OPENAI_API_TEMPERATURE: '0.4',
    AI_API_KEYS_CONFIGURED: { OPENAI_API_KEY: true, GEMINI_API_KEY: false }, OPENAI_API_KEY_ENDPOINT: 'https://ai.example',
};
const answer = { light: { name: '晨', backgroundColor: '#FEFCED', primaryColor: '#234', accentColor: '#f42', secondaryColor: '#456' },
    dark: { name: '夜', backgroundColor: '#121C26', primaryColor: '#def', accentColor: '#aef', secondaryColor: '#abc' } };

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('window', { localStorage: { getItem: () => 'calm' } });
    native.getAiSettings.mockResolvedValue(settings);
    native.saveAiSettings.mockResolvedValue(settings);
    native.requestAi.mockResolvedValue({ status: 200, data: { choices: [{ message: { content: JSON.stringify(answer) } }] } });
});
afterEach(() => vi.unstubAllGlobals());

describe('Android 用户AI服务', () => {
    it('未保存密钥时如实拒绝并保留本地分词', async () => {
        native.getAiSettings.mockResolvedValue({ ...settings, AI_API_KEYS_CONFIGURED: {} });
        await readAndroidAiSettings();
        expect(isLyricSegmentationAiAvailable()).toBe(false);
        const error = await generateThemeFromLyrics('歌词').catch(value => value);
        expect(isMissingAiApiKeyError(error)).toBe(true);
        await expect(requestLyricSegmentation(['歌词'])).rejects.toThrow(/API key not configured/);
        expect(native.requestAi).not.toHaveBeenCalled();
    });

    it('草稿dummy key、地址和模型实际到达原生HTTP边界，连接测试读取真实响应', async () => {
        native.requestAi.mockResolvedValue({ status: 200, data: { choices: [{ message: { content: 'hello Android' } }] } });
        expect(canRunAiConnectionTest()).toBe(true);
        const result = await runAiConnectionTest({ provider: 'openai', presetId: 'custom', apiKey: 'dummy-key', apiUrl: 'https://test.example/v1', model: 'test-model' });
        expect(native.requestAi).toHaveBeenCalledWith(expect.objectContaining({ url: 'https://test.example/v1/chat/completions', apiKey: 'dummy-key',
            data: expect.objectContaining({ model: 'test-model', messages: [{ role: 'user', content: 'hello' }] }) }));
        expect(result).toMatchObject({ ok: true, text: 'hello Android', model: 'test-model' });
    });

    it('保存走加密原生接口且只缓存脱敏状态，主题响应经解析、净化和偏好应用', async () => {
        await saveAndroidAiSettings({ ...settings, OPENAI_API_KEY: 'dummy-key' });
        expect(native.saveAiSettings).toHaveBeenCalledWith({ settings: expect.objectContaining({ OPENAI_API_KEY: 'dummy-key' }) });
        expect(isLyricSegmentationAiAvailable()).toBe(true);
        const theme = await generateThemeFromLyrics('夏夜海风', { songTitle: '夏夜' });
        expect(native.requestAi).toHaveBeenCalledWith(expect.objectContaining({ url: 'https://ai.example/v1/chat/completions', keyName: 'OPENAI_API_KEY',
            data: expect.objectContaining({ model: 'dummy-model', temperature: 0.4,
                messages: [expect.objectContaining({ role: 'system', content: expect.stringContaining('TWO visual theme') }),
                    expect.objectContaining({ role: 'user', content: expect.stringContaining('夏夜海风') })] }) }));
        expect(theme).toMatchObject({ light: { name: '晨', backgroundColor: '#fefced', animationIntensity: 'calm' }, dark: { name: '夜', backgroundColor: '#121c26' } });
    });

    it('分词与模型目录经过相同原生HTTP边界', async () => {
        await readAndroidAiSettings();
        native.requestAi.mockResolvedValueOnce({ status: 200, data: { data: [{ id: 'model-a', display_name: '模型A' }] } });
        const models = await fetchAiModels({ provider: 'openai', presetId: 'custom', apiKey: 'dummy-key', apiUrl: 'https://test.example/v1', model: 'test-model' });
        expect(native.requestAi).toHaveBeenLastCalledWith(expect.objectContaining({ url: 'https://test.example/v1/models', apiKey: 'dummy-key', method: 'GET' }));
        expect(models).toMatchObject({ ok: true, models: [{ id: 'model-a', name: '模型A' }] });
        native.requestAi.mockResolvedValueOnce({ status: 200, data: { choices: [{ message: { content: JSON.stringify({ lines: [['夏夜', '海风']] }) } }] } });
        expect(await requestLyricSegmentation(['夏夜海风'])).toEqual([['夏夜', '海风']]);
        expect(native.requestAi).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ model: 'dummy-model' }) }));
    });

    it('换站点后不把已存密钥发给新地址，读取失败也不保留虚假可用状态', async () => {
        native.getAiSettings.mockResolvedValue({ ...settings, OPENAI_API_URL: 'https://other.example/v1' });
        await readAndroidAiSettings();
        expect(isLyricSegmentationAiAvailable()).toBe(false);
        await expect(generateThemeFromLyrics('歌词')).rejects.toThrow(/API key not configured/);
        expect(native.requestAi).not.toHaveBeenCalled();
        native.getAiSettings.mockResolvedValue(settings);
        await readAndroidAiSettings();
        expect(isLyricSegmentationAiAvailable()).toBe(true);
        native.getAiSettings.mockRejectedValueOnce(new Error('storage unavailable'));
        await expect(readAndroidAiSettings()).rejects.toThrow('storage unavailable');
        expect(isLyricSegmentationAiAvailable()).toBe(false);
    });

    it.each([
        ['gemini', 'gemini', 'gemini-3-flash-preview', 'gemini', 'GEMINI_API_KEY',
            'https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash-preview:generateContent', { candidates: [{ content: { parts: [{ text: 'hello' }] } }] }],
        ['openai', 'anthropic', 'claude-haiku-4-5', 'anthropic', 'OPENAI_API_KEY',
            'https://api.anthropic.com/v1/messages', { content: [{ type: 'text', text: 'hello' }] }],
    ] as const)('%s/%s沿用官方协议请求并解析响应', async (provider, presetId, model, protocol, keyName, url, data) => {
        native.requestAi.mockResolvedValue({ status: 200, data });
        const result = await runAiConnectionTest({ provider, presetId, model, apiKey: 'dummy-key',
            ...(protocol === 'anthropic' ? { apiUrl: 'https://api.anthropic.com/v1' } : {}) });
        expect(result).toMatchObject({ ok: true, text: 'hello', model });
        expect(native.requestAi).toHaveBeenCalledWith(expect.objectContaining({ url, protocol, keyName, apiKey: 'dummy-key' }));
    });

    it('连接失败显示HTTP状态，服务反射的dummy key不进入错误提示', async () => {
        native.requestAi.mockResolvedValue({ status: 401, data: { error: { message: 'dummy-key rejected' } } });
        const result = await runAiConnectionTest({ provider: 'openai', presetId: 'custom', model: 'dummy-model', apiKey: 'dummy-key', apiUrl: 'https://ai.example/v1' });
        expect(result).toMatchObject({ ok: false, status: 401, errorKind: 'http' });
        expect(result.error).not.toContain('dummy-key');
    });
});
