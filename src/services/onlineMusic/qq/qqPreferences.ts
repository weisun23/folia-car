import i18n from '../../../i18n/config';
import type { RecommendationPreference } from '../../../types/onlineMusic';
import { OnlineProviderError } from '../../../types/onlineMusic';
import { hasUsableQqSession, requestQq } from './qqTransport';

// 私人 FM 和每日 30 首共用账号偏好。熟悉度和情绪按三档显示，其余为可调比例。
const labels = new Map(Object.entries({
    10008: 'familiarity', 10009: 'mood', 10010: 'coverLive', 10007: 'instrumental', 10003: 'mandarin',
    10004: 'english', 10006: 'japanese', 10005: 'korean', 10011: 'cantonese', 10012: 'ai',
}));
const choices = new Map([
    ['10008', ['explore', 'keep', 'familiar']],
    ['10009', ['sad', 'keep', 'happy']],
]);
const scores = [25, 50, 75];
type Profile = { key?: unknown; name?: unknown; score?: unknown };

/** 保持后端的项目顺序。新项目使用平台原名，缺少数值的项不能参与保存。 */
export const getQqRecommendationPreferences = async (): Promise<RecommendationPreference[]> => {
    if (!hasUsableQqSession()) throw new OnlineProviderError('auth-required', 'QQ sign-in required', 'qq');
    try {
        const answer = await requestQq<{ profiles?: Profile[] }>('user_recommendation_preferences');
        if (!Array.isArray(answer?.profiles)) throw new OnlineProviderError('invalid-response', 'Missing music preferences', 'qq');
        const items = answer.profiles.flatMap((profile): RecommendationPreference[] => {
            const key = typeof profile?.key === 'string' ? profile.key.trim() : '';
            const score = profile?.score;
            if (!key || typeof score !== 'number' || !Number.isFinite(score)) return [];
            const name = typeof profile.name === 'string' ? profile.name.trim() : '';
            const label = labels.has(key) ? i18n.t(`home.musicPreferences.${labels.get(key)}`) : name || key;
            const options = choices.get(key);
            if (options) {
                return [{
                    kind: 'choice', key, label, value: score < 50 ? 25 : score > 50 ? 75 : 50, defaultValue: 50,
                    options: options.map((id, index) => ({ label: i18n.t(`home.musicPreferences.${id}`), value: scores[index] })),
                }];
            }
            return [{
                kind: 'ratio', key, label, value: Math.min(99, Math.max(1, score)),
                min: 1, max: 99, defaultValue: 50, snapWithin: 4,
            }];
        });
        console.info('[QQProvider] 音乐偏好已读取', { items: items.length });
        return items;
    } catch (error) {
        if (error instanceof OnlineProviderError && error.httpStatus === 422) return [];
        throw error;
    }
};

/** 只写入有改动的项。已经发出但核对失败时提示刷新确认，不自动重发。 */
export const saveQqRecommendationPreferences = async (changes: Record<string, number>): Promise<{ confirmed: boolean }> => {
    if (!hasUsableQqSession()) throw new OnlineProviderError('auth-required', 'QQ sign-in required', 'qq');
    const profiles = Object.entries(changes).map(([key, score]) => {
        if (!key.trim() || !Number.isInteger(score) || score < 1 || score > 99 || (choices.has(key) && !scores.includes(score))) {
            throw new OnlineProviderError('invalid-response', 'Invalid preference score', 'qq');
        }
        return { key, score };
    });
    if (!profiles.length) return { confirmed: true };
    try {
        const answer = await requestQq<{ verified?: boolean; writeAttempted?: boolean }>(
            'user_recommendation_preferences_update', {}, { profiles },
        );
        const confirmed = answer?.writeAttempted === false || answer?.verified === true;
        console.info('[QQProvider] 音乐偏好已提交', { changed: profiles.length, confirmed });
        return { confirmed };
    } catch (error) {
        if (error instanceof OnlineProviderError && (error.cause as { writeAttempted?: boolean })?.writeAttempted === true) {
            console.warn('[QQProvider] 音乐偏好已提交，读回失败', error);
            return { confirmed: false };
        }
        throw error;
    }
};
