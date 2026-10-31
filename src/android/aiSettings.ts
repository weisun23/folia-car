import { FoliaCar } from './nativeBridge';
import { openAIEndpointOf } from '../utils/openAIEndpoint';

// Android AI配置只通过原生加密存储读写；渲染层仅持有脱敏状态。
export interface AndroidAiSettings {
    AI_PROVIDER?: string;
    AI_PROVIDER_PRESET?: string;
    OPENAI_API_URL?: string;
    OPENAI_API_MODEL?: string;
    GEMINI_API_MODEL?: string;
    OPENAI_API_TEMPERATURE?: string;
    OPENAI_API_STREAM?: boolean;
    USE_SYSTEM_PROXY_FOR_AI?: boolean;
    AI_API_KEYS_CONFIGURED?: { GEMINI_API_KEY?: boolean; OPENAI_API_KEY?: boolean };
    OPENAI_API_KEY_ENDPOINT?: string | null;
}

let ready = false;

/** 缓存的只有可用状态，不保留用户输入或已存密钥。 */
const rememberStatus = (settings: AndroidAiSettings): AndroidAiSettings => {
    ready = settings.AI_PROVIDER === 'openai'
        ? settings.AI_API_KEYS_CONFIGURED?.OPENAI_API_KEY === true
            && settings.OPENAI_API_KEY_ENDPOINT === openAIEndpointOf(settings.OPENAI_API_URL)
        : settings.AI_API_KEYS_CONFIGURED?.GEMINI_API_KEY === true;
    return settings;
};

/** 读取原生脱敏配置，密钥留在Keystore加密存储内。 */
export const readAndroidAiSettings = async (): Promise<AndroidAiSettings> => {
    try { return rememberStatus(await FoliaCar.getAiSettings()); }
    catch (error) { ready = false; throw error; }
};

/** 原生端原子保存整份配置；空白密钥草稿保留已存密钥，清除须明确指定。 */
export const saveAndroidAiSettings = async (settings: Record<string, unknown>, clearKey?: string): Promise<AndroidAiSettings> => (
    rememberStatus(await FoliaCar.saveAiSettings({ settings, ...(clearKey ? { clearKey } : {}) }))
);

export const hasAndroidAiCredentials = (): boolean => ready;
