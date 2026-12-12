import i18n from '../../../i18n/config';
import type { UnifiedSong } from '../../../types';
import type { PersonalFmRequestOptions, ProviderCollection } from '../../../types/onlineMusic';
import { OnlineProviderError } from '../../../types/onlineMusic';
import { PERSONAL_FM_MODES, PERSONAL_FM_SCENE_CATEGORIES, type PersonalFmCatalog } from '../fmModes';
import { normalizeQqSong } from './qqNormalize';
import { hasUsableQqSession, requestQq } from './qqTransport';

// 猜你喜欢是独立电台。模式只影响本轮取歌，不改账号上的音乐偏好。
export const QQ_GUESS_YOU_LIKE_STATION = 'guess-you-like';
const DEFAULT_POOL = '1000';
const CATALOG_TTL_MS = 10 * 60_000;
const sceneKey = (name: string) => name.toLowerCase().replace(/\s+/g, '');
const SCENE_NAMES = {
    mood: ['深夜emo', '放松', '提神'],
    activity: ['宅家', '助眠', '暴汗时刻', '专注', '放假', '散步', '旅行', '起床', '通勤'],
    genre: ['动感DJ', 'R&B', 'Kpop', 'Lo-fi音乐', '年代金曲', 'AI尝鲜'],
    language: ['粤语'],
};
const categories = [...PERSONAL_FM_SCENE_CATEGORIES,
    { id: 'other', labelKey: 'home.guessOther', labelFallback: 'Other' },
    { id: 'suggested', labelKey: 'home.guessSuggested', labelFallback: 'Suggested' }];
const sceneCategories = new Map(Object.entries(SCENE_NAMES)
    .flatMap(([category, names]) => names.map(name => [sceneKey(name), category] as const)));

type Mode = { poolId?: unknown; name?: unknown; cover?: unknown };
type Station = { catalog: PersonalFmCatalog; familiar?: string; explore?: string; cover?: string };
export const QQ_DEFAULT_FM_CATALOG: PersonalFmCatalog = { modes: [PERSONAL_FM_MODES[0]], categories: [], scenes: [] };
let catalogTask: Promise<Station> | null = null;
let catalogAt = 0;
let generation = 0;

/** 登出或换号时丢掉上个账号的目录，迟到的请求也不能再发起下一次读取。 */
export const clearQqGuessYouLikeCatalog = () => {
    catalogTask = null;
    generation++;
};

/** 主模式和场景会重复出现在推荐组，优先保留原始分组和组内顺序。 */
const readStation = async (): Promise<Station> => {
    const response = await requestQq<{ primaryModes?: Mode[]; scenes?: Mode[]; recommended?: Mode[] }>('user_guess_you_like_modes');
    const station: Station = { catalog: QQ_DEFAULT_FM_CATALOG };
    const seen = new Set([DEFAULT_POOL]);
    const scenes: PersonalFmCatalog['scenes'] = [];
    const primary = Array.isArray(response?.primaryModes) ? response.primaryModes : [];
    if (!primary.length && (!Array.isArray(response?.scenes) || !response.scenes.length)) {
        throw new OnlineProviderError('invalid-response', 'Missing radio modes', 'qq');
    }
    const nameOf = (item: Mode) => typeof item?.name === 'string' ? item.name.trim().replace(/模式$/, '') : '';
    const poolOf = (item: Mode) => /^[1-9]\d{0,9}$/.test(String(item?.poolId)) ? String(item.poolId) : '';
    for (const item of primary) {
        const name = nameOf(item);
        const pool = poolOf(item);
        if (typeof item?.cover === 'string' && item.cover && (!station.cover || name === '默认')) station.cover = item.cover;
        if (!pool || seen.has(pool)) continue;
        if (name === '熟悉' && !station.familiar) station.familiar = pool;
        else if (name === '探索' && !station.explore) station.explore = pool;
        else continue;
        seen.add(pool);
    }
    const addScenes = (items?: Mode[], suggested = false) => {
        if (!Array.isArray(items)) return;
        for (const item of items) {
            const id = poolOf(item);
            const name = nameOf(item);
            if (!id || !name || seen.has(id)) continue;
            seen.add(id);
            const category = suggested ? 'suggested' : sceneCategories.get(sceneKey(name)) ?? 'other';
            scenes.push({ id, category, labelKey: '', labelFallback: name, keywords: [name, id] });
        }
    };
    addScenes(response?.scenes);
    addScenes(primary.filter(item => !['默认', '探索', '熟悉'].includes(nameOf(item))));
    addScenes(response?.recommended, true);
    const rows = categories.filter(row => scenes.some(entry => entry.category === row.id));
    const modes = PERSONAL_FM_MODES.filter(({ id }) => id === 'DEFAULT' || (id === 'FAMILIAR' && station.familiar)
        || (id === 'EXPLORE' && station.explore) || (id === 'SCENE_RCMD' && scenes.length > 0));
    station.catalog = {
        stationNameKey: 'home.guessYouLike', modes, categories: rows,
        scenes: rows.flatMap(row => scenes.filter(item => item.category === row.id)),
    };
    console.info('[QQProvider] 猜你喜欢目录已读取', { modes: modes.length, scenes: scenes.length });
    return station;
};

/** 目录只在进入电台时读，卡片与模式面板共用，失败不缓存。 */
const stationCatalog = (): Promise<Station> => {
    if (!hasUsableQqSession()) return Promise.resolve({ catalog: QQ_DEFAULT_FM_CATALOG });
    if (!catalogTask || Date.now() - catalogAt > CATALOG_TTL_MS) {
        catalogAt = Date.now();
        const task = readStation().catch(error => {
            if (catalogTask === task) catalogTask = null;
            if (!(error instanceof OnlineProviderError && error.code === 'unsupported')) {
                console.warn('[QQProvider] 猜你喜欢模式读取失败', error);
            }
            return { catalog: QQ_DEFAULT_FM_CATALOG };
        });
        catalogTask = task;
    }
    return catalogTask;
};

/** 私人 FM 不宣告听歌模式，只有打开猜你喜欢才展示其目录。 */
export const getQqFmCatalog = async (station?: string): Promise<PersonalFmCatalog> => {
    if (!station) return QQ_DEFAULT_FM_CATALOG;
    if (station !== QQ_GUESS_YOU_LIKE_STATION) throw new OnlineProviderError('unsupported', 'Unknown radio', 'qq');
    const mine = generation;
    const { catalog } = await stationCatalog();
    return mine === generation ? catalog : QQ_DEFAULT_FM_CATALOG;
};

/** 用目录里的电台图，不为封面额外消耗一批歌曲。旧后端仍由私人 FM 回落到猜你喜欢。 */
export const getQqGuessYouLikeCard = async (): Promise<ProviderCollection | null> => {
    if (!hasUsableQqSession()) return null;
    const mine = generation;
    const { cover } = await stationCatalog();
    if (mine !== generation || !catalogTask) return null;
    return {
        providerId: 'qq', id: 'station-guess-you-like', type: 'radio', name: i18n.t('home.guessYouLike'),
        description: i18n.t('home.guessModes'), coverUrl: cover,
        personalFm: { mode: 'DEFAULT', scene: null, station: QQ_GUESS_YOU_LIKE_STATION },
    };
};

/** 默认模式固定使用池 1000；模式过期、歌池为空或旧后端没有该路由时读常规推荐。 */
export const getQqGuessYouLikeBatch = async (options: PersonalFmRequestOptions): Promise<UnifiedSong[]> => {
    const mine = generation;
    let pool: string | undefined;
    if (!options.mode || options.mode === 'DEFAULT') pool = DEFAULT_POOL;
    else if (options.mode === 'SCENE_RCMD' && options.submode && /^[1-9]\d{0,9}$/.test(options.submode)) pool = options.submode;
    else if (options.mode === 'FAMILIAR' || options.mode === 'EXPLORE') {
        const catalog = await stationCatalog();
        pool = options.mode === 'FAMILIAR' ? catalog.familiar : catalog.explore;
    }
    if (mine !== generation || !hasUsableQqSession()) return [];
    if (pool) {
        try {
            const answer = await requestQq<{ songs?: unknown[] }>('user_guess_you_like_tracks', { pool });
            const songs = Array.isArray(answer?.songs) ? answer.songs.map(normalizeQqSong).filter(song => song.qqMid) : [];
            if (songs.length) return mine === generation ? songs : [];
        } catch (error) {
            if (error instanceof OnlineProviderError && error.code === 'auth-required') throw error;
            console.warn('[QQProvider] 指定歌池读取失败，尝试默认推荐', error);
        }
    }
    if (mine !== generation || !hasUsableQqSession()) return [];
    const answer = await requestQq<{ songs?: unknown[] }>('user_guess_you_like');
    return mine === generation && Array.isArray(answer?.songs) ? answer.songs.map(normalizeQqSong).filter(song => song.qqMid) : [];
};
