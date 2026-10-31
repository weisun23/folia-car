import { FoliaCar } from './nativeBridge';
import { readAndroidAiSettings, type AndroidAiSettings } from './aiSettings';
import { getAiAdapter, resolveAiConnection } from '../../shared/ai/providerRegistry.mjs';
import { buildCompatibleBody, exhaustedByReasoning } from '../../shared/ai/compatibleBody.mjs';
import { walkAttempts } from '../../shared/ai/attemptRunner.mjs';
import { budgetFor } from '../../shared/ai/aiTasks.mjs';
import { generateContentUrl } from '../../shared/ai/gemini.mjs';
import { buildSegmentationSourcePrompt, buildSegmentationSystemPrompt, SEGMENTATION_JSON_SCHEMA,
    SEGMENTATION_GEMINI_SCHEMA, SEGMENTATION_SCHEMA_NAME, SEGMENTATION_MAX_OUTPUT_TOKENS } from '../../shared/lyricSegmentationPrompt.mjs';
import { buildThemeSourcePrompt, THEME_GENERATION_PROMPT_PREFIX, parseAiThemeJsonInput } from '../utils/aiThemePrompts';
import { openAIEndpointOf } from '../utils/openAIEndpoint';

// Android AI请求复用官方提供商适配器和提示词，凭据只在原生HTTP边界注入，不经过音乐HTTP白名单。
type AiTask = 'theme' | 'segmentation' | 'test';
type AiConnection = ReturnType<typeof resolveAiConnection>;
type Reply = {
    choices?: { message?: { content?: string; reasoning_content?: string; refusal?: string }; finish_reason?: string }[];
    usage?: object;
    content?: { type?: string; text?: string }[];
    candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
};

/** 表单草稿只用于本次测试或模型列表，不覆盖已保存配置。 */
const settingsOf = (payload: AiConnectionTestPayload): AndroidAiSettings => ({
    AI_PROVIDER: payload.provider, AI_PROVIDER_PRESET: payload.presetId, OPENAI_API_URL: payload.apiUrl,
    OPENAI_API_MODEL: payload.model, GEMINI_API_MODEL: payload.model,
});

/** 将base URL或完整接口统一为本次协议的路径，拒绝带凭据的URL。 */
const endpoint = (connection: AiConnection, operation: 'completion' | 'models'): string => {
    const adapter = getAiAdapter(connection.adapterId);
    if (!adapter) throw new Error('Invalid AI provider');
    const parsed = new URL(connection.apiUrl || adapter.endpoints[0].baseUrl);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash) {
        throw new Error('Invalid AI endpoint');
    }
    if (connection.protocol === 'gemini' && operation === 'completion') {
        if (!/^[\w.-]{1,256}$/.test(connection.model.replace(/^models\//, ''))) throw new Error('Invalid AI model');
        return generateContentUrl(connection.model.replace(/^models\//, ''));
    }
    const base = parsed.pathname.replace(/\/+$/, '').replace(/\/(?:chat\/completions|messages)$/, '') || '/v1';
    parsed.pathname = operation === 'models'
        ? adapter.models?.path || `${base}/models`
        : `${base}/${connection.protocol === 'anthropic' ? 'messages' : 'chat/completions'}`;
    return parsed.toString();
};

const keyNameOf = (connection: AiConnection) => connection.protocol === 'gemini' ? 'GEMINI_API_KEY' : 'OPENAI_API_KEY';

/** 只有脱敏状态与当前地址一致时才允许动用已存密钥。原生端会独立再校验一次。 */
const requireSavedKey = (settings: AndroidAiSettings, connection: AiConnection) => {
    const keyName = keyNameOf(connection);
    if (!settings.AI_API_KEYS_CONFIGURED?.[keyName]
        || (keyName === 'OPENAI_API_KEY' && settings.OPENAI_API_KEY_ENDPOINT !== openAIEndpointOf(connection.apiUrl))) {
        throw new Error('API key not configured for Android');
    }
};

/** 不返回上游原始错误正文，避免服务把请求凭据反射进日志或设置页。 */
const request = async (connection: AiConnection, url: string, method: 'GET' | 'POST', data?: object, apiKey?: string) => {
    const response = await FoliaCar.requestAi({ url, method, protocol: connection.protocol, keyName: keyNameOf(connection),
        ...(apiKey?.trim() ? { apiKey: apiKey.trim() } : {}), ...(data ? { data } : {}) });
    let json = response.data;
    if (typeof json === 'string') {
        try { json = JSON.parse(json); }
        catch {
            if (response.status >= 200 && response.status < 300) throw new Error('Invalid AI response');
            json = {};
        }
    }
    return { status: response.status, json };
};

/** 读取各协议正文；推理片段不当作用户可见回答。 */
const textOf = (reply: Reply, connection: AiConnection): string => {
    if (connection.protocol === 'gemini') return reply.candidates?.[0]?.content?.parts?.filter(part => !part.thought).map(part => part.text ?? '').join('') ?? '';
    if (connection.protocol === 'anthropic') return reply.content?.filter(part => part.type === 'text').map(part => part.text ?? '').join('') ?? '';
    if (reply.choices?.[0]?.message?.refusal) throw new Error('AI model refused request');
    return reply.choices?.[0]?.message?.content ?? '';
};

/** 官方适配器负责请求体与推理兼容重试，Android仅负责发送与读取响应。 */
const complete = async (settings: AndroidAiSettings, task: AiTask, sourcePrompt: string, systemPrompt?: string,
    schema?: object, geminiSchema?: object, apiKey?: string) => {
    const connection = resolveAiConnection(settings);
    if (!connection.model || (connection.presetId === 'custom' && !connection.apiUrl.trim())) throw new Error('Invalid AI configuration');
    if (!apiKey?.trim()) requireSavedKey(settings, connection);
    const adapter = getAiAdapter(connection.adapterId);
    if (!adapter) throw new Error('Invalid AI provider');
    const url = endpoint(connection, 'completion');
    const { result } = await walkAttempts({ adapter, task, url, model: connection.model, attempts: adapter.attempts(task, connection.model),
        send: async attempt => {
            const bodyRequest = { task, model: connection.model, attempt, sourcePrompt, systemPrompt, schema, geminiSchema,
                schemaName: task === 'segmentation' ? SEGMENTATION_SCHEMA_NAME : 'dual_theme',
                budget: budgetFor(task, task === 'test' ? 512 : task === 'segmentation' ? SEGMENTATION_MAX_OUTPUT_TOKENS : 8192, attempt),
                temperature: Number(settings.OPENAI_API_TEMPERATURE || '0.7') };
            // 原生HTTP返回整段JSON；不向不具备流解析的Android路径发送stream=true。
            const body = connection.protocol === 'openai' ? buildCompatibleBody(adapter, bodyRequest) : adapter.buildBody!(bodyRequest);
            const { status, json } = await request(connection, url, 'POST', body, apiKey);
            const reply = json as Reply;
            return status >= 200 && status < 300
                ? { ok: true, status, content: textOf(reply, connection), exhausted: exhaustedByReasoning(reply.choices?.[0], reply.usage, adapter) }
                : { ok: false, status, errorBody: JSON.stringify(json).slice(0, 16384), errorText: `AI request failed (HTTP ${status})` };
        } });
    if (!result.ok) throw Object.assign(new Error(`AI request failed (HTTP ${result.status})`), { status: result.status });
    return { text: String(result.content ?? ''), model: connection.model, status: result.status };
};

/** 主题输出复用现有提示词及JSON校验入口；缺少明暗主题时拒绝，避免伪装成功。 */
export const requestAndroidTheme = async (lyrics: string, options?: { isPureMusic?: boolean; songTitle?: string }) => {
    const settings = await readAndroidAiSettings();
    const { text } = await complete(settings, 'theme', buildThemeSourcePrompt(lyrics.slice(0, 24000), options?.isPureMusic === true, options?.songTitle), THEME_GENERATION_PROMPT_PREFIX);
    const theme = parseAiThemeJsonInput(text);
    console.info('[AndroidAI] 主题响应已解析');
    return theme;
};

/** 逐行分词使用与桌面端相同的提示词和两种协议schema。 */
export const requestAndroidSegmentation = async (lines: string[]) => {
    const { text } = await complete(await readAndroidAiSettings(), 'segmentation', buildSegmentationSourcePrompt(lines),
        buildSegmentationSystemPrompt(), SEGMENTATION_JSON_SCHEMA, SEGMENTATION_GEMINI_SCHEMA);
    if (!text) throw new Error('AI response was empty');
    return JSON.parse(text).lines as unknown;
};

/** 使用当前表单值测试，空白草稿密钥只使用当前站点绑定的已存密钥。 */
export const testAndroidAiConnection = async (payload: AiConnectionTestPayload): Promise<AiConnectionTestResult> => {
    const started = Date.now();
    try {
        const settings = { ...await readAndroidAiSettings(), ...settingsOf(payload) };
        const result = await complete(settings, 'test', 'hello', undefined, undefined, undefined, payload.apiKey);
        return { ok: true, durationMs: Date.now() - started, ...result, ...(!result.text ? { emptyReason: 'empty' as const } : {}) };
    } catch (error) {
        const status = error && typeof error === 'object' && 'status' in error && typeof error.status === 'number' ? error.status : undefined;
        const configError = error instanceof Error && /^(?:Invalid AI|API key not configured)/.test(error.message);
        return { ok: false, durationMs: Date.now() - started, ...(status ? { status } : {}),
            errorKind: status ? 'http' : configError ? 'config' : 'network',
            error: status ? `AI request failed (HTTP ${status})` : 'AI connection failed; check endpoint, model and API key' };
    }
};

/** 有界分页读取官方适配器的模型目录，不向设置页暴露凭据。 */
export const listAndroidAiModels = async (payload: AiConnectionTestPayload): Promise<AiModelListResult> => {
    try {
        const settings = { ...await readAndroidAiSettings(), ...settingsOf(payload) };
        const connection = resolveAiConnection(settings);
        if (!payload.apiKey.trim()) requireSavedKey(settings, connection);
        if (connection.presetId === 'custom' && !connection.apiUrl.trim()) return { ok: false, errorKind: 'config' };
        const adapter = getAiAdapter(connection.adapterId);
        if (!adapter) return { ok: false, errorKind: 'config' };
        const catalogue = adapter.models;
        if (!catalogue) return { ok: false, errorKind: 'empty', suggestedModels: adapter.suggestedModels };
        const url = new URL(endpoint(connection, 'models'));
        Object.entries(catalogue.query ?? {}).forEach(([key, value]) => url.searchParams.set(key, value));
        const models = new Map<string, { id: string; name: string }>();
        for (let page = 0; page < 10; page += 1) {
            const { status, json } = await request(connection, url.toString(), 'GET', undefined, payload.apiKey);
            if (status < 200 || status >= 300) return { ok: false, status, errorKind: status === 401 || status === 403 ? 'auth' : 'http' };
            const rows = catalogue.rows(json);
            if (!Array.isArray(rows)) return { ok: false, errorKind: 'invalid' };
            for (const row of rows) {
                const raw = catalogue.id(row);
                const id = typeof raw === 'string' ? raw.replace(/^models\//, '') : '';
                if (id && catalogue.keep(row, id)) models.set(id, { id, name: String(catalogue.name(row) || id) });
            }
            const next = catalogue.next?.(json, rows, page);
            if (!next || models.size >= 5000) break;
            if (next.value === undefined || next.value === null || next.value === '') return { ok: false, errorKind: 'invalid' };
            url.searchParams.set(next.param, String(next.value));
        }
        return { ok: models.size > 0, models: [...models.values()], ...(models.size ? {} : { errorKind: 'empty' as const }) };
    } catch {
        return { ok: false, errorKind: 'network' };
    }
};
