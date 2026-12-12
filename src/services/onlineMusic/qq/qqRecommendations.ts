import type { UnifiedSong } from '../../../types';
import type { MediaId, OnlineRecommendationProvider, PersonalFmRequestOptions, ProviderCollection } from '../../../types/onlineMusic';
import { OnlineProviderError } from '../../../types/onlineMusic';
import { usePersonalFmModeStore } from '../../../stores/usePersonalFmModeStore';
import { useOnlineProviderAccountStore } from '../../../stores/useOnlineProviderAccountStore';
import { DEFAULT_PERSONAL_FM_SELECTION } from '../fmModes';
import {
    clearQqGuessYouLikeCatalog, getQqFmCatalog, getQqGuessYouLikeBatch, getQqGuessYouLikeCard,
    QQ_DEFAULT_FM_CATALOG, QQ_GUESS_YOU_LIKE_STATION,
} from './qqGuessYouLike';
import { normalizeQqCollection, normalizeQqSong } from './qqNormalize';
import { clearQqListeningRanks, getQqListeningRankCollections } from './qqLists';
import { getQqRecommendationPreferences, saveQqRecommendationPreferences } from './qqPreferences';
import { hasUsableQqSession, requestQq, type QqOperation, type QqParams } from './qqTransport';

// src/services/onlineMusic/qq/qqRecommendations.ts
// QQ 音乐的私人 FM、猜你喜欢、每日 30 首与历史、推荐歌单和不喜欢。
// 出错时用状态码加固定的 errorKey 说明原因：422 是「上游成功但没有数据」，不是网络错误；旧后端没有这些路由，回 404。

// 422（resource.not-found）是确实没有数据；404 是这个后端还没有这条路由。两者都当成空结果，不算失败。
const isEmptyAnswer = (error: unknown): boolean => error instanceof OnlineProviderError && (
    error.code === 'unsupported'
    || (error.code === 'network' && error.httpStatus === 422)
);

let personalFmPage = 1;
let generation = 0;

/** 换号、登出或清理运行缓存时失效所有旧批次，包括已进入旧版路由回退的请求。 */
export const resetQqPersonalFmPage = (): void => {
    generation++;
    personalFmPage = 1;
    clearQqGuessYouLikeCatalog();
    clearQqListeningRanks();
    const modes = usePersonalFmModeStore.getState();
    if (modes.providerSelections.qq?.station) {
        modes.setCatalog('qq', QQ_DEFAULT_FM_CATALOG);
        modes.setProviderSelection('qq', DEFAULT_PERSONAL_FM_SELECTION);
    }
};

/** 有效账号下读取歌曲。只有私人 FM 的 404 才回退到旧版猜你喜欢。 */
const loadRecommendedSongs = async (operation: QqOperation, params?: QqParams): Promise<UnifiedSong[]> => {
    if (!hasUsableQqSession()) return [];
    const mine = generation;
    try {
        const response = params ? await requestQq<{ songs?: unknown[] }>(operation, params)
            : await requestQq<{ songs?: unknown[] }>(operation);
        if (mine !== generation) return [];
        const songs = Array.isArray(response?.songs) ? response.songs.map(normalizeQqSong).filter(song => song.qqMid) : [];
        if (operation === 'user_personal_fm' && songs.length && params?.page === personalFmPage) {
            personalFmPage = personalFmPage >= 100 ? 1 : personalFmPage + 1;
        }
        return songs;
    } catch (error) {
        if (mine !== generation) return [];
        if (operation === 'user_personal_fm' && error instanceof OnlineProviderError && error.code === 'unsupported') {
            return loadRecommendedSongs('user_guess_you_like');
        }
        if (isEmptyAnswer(error)) return [];
        throw error;
    }
};

/**
 * 上游私人 FM 页码为 1–100。有歌才推进，同页并发只推进一次；猜你喜欢的歌池独立于此页码。
 * 批内按 songmid 去重，跨批由播放队列过滤。
 * 失败只记日志、回空：FM 续歌和首页电台卡都按「这次没有歌」处理，不让一次上游拒绝（22006）拖垮整页。
 */
const getPersonalFm = async (options?: PersonalFmRequestOptions): Promise<UnifiedSong[]> => {
    if (!hasUsableQqSession()) return [];
    const mine = generation;
    if (options?.station && options.station !== QQ_GUESS_YOU_LIKE_STATION) return [];
    try {
        const batch = options?.station === QQ_GUESS_YOU_LIKE_STATION
            ? await getQqGuessYouLikeBatch(options) : await loadRecommendedSongs('user_personal_fm', { page: personalFmPage });
        if (mine !== generation || !hasUsableQqSession()) return [];
        return batch.filter((song, index) => batch.findIndex(other => other.qqMid === song.qqMid) === index);
    } catch (error) {
        console.warn('[QQProvider] personal-fm:failed', error);
        return [];
    }
};

// 后端没有 refresh 参数，同一天拿到的是同一批，所以忽略「换一批」。
const getDailySongs = (): Promise<UnifiedSong[]> => loadRecommendedSongs('user_daily_songs');

/** 历史日推按实际开放的日期展示，不补齐没有记录的日期。 */
const getHistoryDates = async (): Promise<string[]> => {
    if (!hasUsableQqSession()) return [];
    const mine = generation;
    try {
        const response = await requestQq<{ dates?: unknown }>('user_daily_history_dates');
        if (mine !== generation || !Array.isArray(response?.dates)) return [];
        return response.dates.filter((date): date is string => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date));
    } catch (error) {
        if (mine !== generation || isEmptyAnswer(error)) return [];
        throw error;
    }
};

/** 上游只认数字歌曲 ID。写入已接受时即使首屏核对失败也不重发，未收到回执则明确报错。 */
const dislikeSong = async (id: MediaId): Promise<{ removed: true }> => {
    if (!hasUsableQqSession()) throw new OnlineProviderError('auth-required', 'QQ sign-in required', 'qq');
    const songId = String(id).trim();
    if (!/^[1-9]\d*$/.test(songId)) throw new OnlineProviderError('invalid-response', 'Missing numeric song ID', 'qq');
    try {
        const response = await requestQq<{ accepted?: boolean; verified?: boolean }>('user_blacklist_add', {}, { songs: [songId] });
        if (response?.verified !== true && response?.accepted !== true) {
            throw new OnlineProviderError('invalid-response', 'Missing blacklist acknowledgement', 'qq', response);
        }
        console.info('[QQProvider] 不喜欢已受理', { verified: response.verified === true });
        return { removed: true };
    } catch (error) {
        const body = error instanceof OnlineProviderError ? error.cause as { writeAttempted?: boolean; accepted?: boolean } : null;
        if (body?.writeAttempted === true && body.accepted === true) {
            console.warn('[QQProvider] 不喜欢已受理，读回校验失败', error);
            return { removed: true };
        }
        console.warn('[QQProvider] 不喜欢未确认', error);
        throw error;
    }
};

// `/recommend/playlists` 的 limit 默认 25、最多 60；有会话就带凭证读，没有就匿名读。
const RECOMMEND_PLAYLISTS_MAX = 60;

const getRecommendedPlaylists = async (limit: number): Promise<ProviderCollection[]> => {
    const safeLimit = Math.min(RECOMMEND_PLAYLISTS_MAX, Math.max(1, Math.floor(limit) || 1));
    try {
        const response = await requestQq<any>('recommend_playlists', { limit: safeLimit });
        const playlists = Array.isArray(response?.playlists) ? response.playlists : [];
        return playlists
            .map((item: unknown) => normalizeQqCollection(item))
            .filter((collection: ProviderCollection) => collection.id !== '' && Boolean(collection.name))
            .slice(0, safeLimit);
    } catch (error) {
        // 首页三块推荐一起取，推荐歌单失败不该连 FM 和日推一起拖下去。
        if (!isEmptyAnswer(error)) console.warn('[QQProvider] recommended-playlists:failed', error);
        return [];
    }
};

/** 登录后额外展示个人电台，推荐歌单仍可匿名访问。 */
const getRecommendedCollections = async (limit: number): Promise<ProviderCollection[]> => {
    const mine = generation;
    const user = useOnlineProviderAccountStore.getState().accounts.qq?.user;
    const [playlists, card, ranks] = await Promise.all([
        getRecommendedPlaylists(limit), getQqGuessYouLikeCard(),
        user && limit > 1 ? getQqListeningRankCollections(user) : [],
    ]);
    if (mine !== generation) return [];
    return [...(card ? [card] : []), ...ranks, ...playlists].slice(0, Math.max(1, limit));
};

export const qqRecommendations: OnlineRecommendationProvider = {
    getPersonalFm,
    getPersonalFmCatalog: getQqFmCatalog,
    getRecommendationPreferences: getQqRecommendationPreferences,
    saveRecommendationPreferences: saveQqRecommendationPreferences,
    getDailySongs,
    getHistoryDates,
    getHistorySongs: entry => loadRecommendedSongs('user_daily_history', { date: typeof entry === 'string' ? entry : entry.id }),
    dislikeSong,
    getRecommendedCollections,
};
