import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// test/unit/onlineMusic/qqRecommendations.test.ts
// 推荐路由的响应形状取自 qq-music-api 3.3.0 的使用文档（docs/README.md「猜你喜欢、电台与推荐歌单」）；数字与名字是虚构示例。

const requestMock = vi.hoisted(() => vi.fn());
const transportState = vi.hoisted(() => ({ hasSession: true }));

vi.mock('@/services/onlineMusic/qq/qqTransport', () => ({
    hasQqSession: () => transportState.hasSession,
    hasUsableQqSession: () => transportState.hasSession,
    requestQq: requestMock,
}));

import { qqRecommendations, resetQqPersonalFmPage } from '@/services/onlineMusic/qq/qqRecommendations';
import { getQqListTracks } from '@/services/onlineMusic/qq/qqLists';
import { useOnlineProviderAccountStore } from '@/stores/useOnlineProviderAccountStore';
import { OnlineProviderError } from '@/types/onlineMusic';

const song = (mid: string, id: number) => ({
    mid,
    id,
    name: `歌 ${mid}`,
    singer: [{ mid: 'singer-mid', name: '歌手' }],
    album: { mid: 'album-mid', name: '专辑' },
    file: { media_mid: `${mid}-media` },
    interval: 200,
});

const emptyAnswer = () => new OnlineProviderError('network', 'QQMusicApi user_daily_songs failed: HTTP 422', 'qq', { errorKey: 'resource.not-found' }, 422);
const missingRoute = () => new OnlineProviderError('unsupported', 'QQMusicApi has no user_daily_songs route', 'qq', undefined, 404);
const upstreamFailure = () => new OnlineProviderError('network', 'QQMusicApi failed: HTTP 502', 'qq', { errorKey: 'recommendation.rejected' }, 502);

describe('QQ recommendations', () => {
    beforeEach(() => {
        requestMock.mockReset();
        resetQqPersonalFmPage();
        useOnlineProviderAccountStore.setState({ accounts: {} });
        transportState.hasSession = true;
        vi.spyOn(console, 'warn').mockImplementation(() => { });
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    describe('daily songs', () => {
        it('reads today\'s songs onto songmid identity', async () => {
            requestMock.mockResolvedValueOnce({ code: 200, songs: [song('mid-a', 101), song('mid-b', 102)] });

            const songs = await qqRecommendations.getDailySongs!();

            expect(requestMock).toHaveBeenCalledWith('user_daily_songs');
            expect(songs.map(item => [item.qqMid, item.id])).toEqual([['mid-a', 101], ['mid-b', 102]]);
        });

        // 这几条都要登录：没有会话就不发请求，一个 401 只会把空会话再清一遍。
        it('asks nothing without a session', async () => {
            transportState.hasSession = false;
            await expect(qqRecommendations.getDailySongs!()).resolves.toEqual([]);
            expect(requestMock).not.toHaveBeenCalled();
        });

        it('treats 422 (no data) and a backend without the route as an empty day', async () => {
            requestMock.mockRejectedValueOnce(emptyAnswer()).mockRejectedValueOnce(missingRoute());
            await expect(qqRecommendations.getDailySongs!()).resolves.toEqual([]);
            await expect(qqRecommendations.getDailySongs!()).resolves.toEqual([]);
        });

        it('surfaces a real failure so the daily view can say so', async () => {
            requestMock.mockRejectedValueOnce(upstreamFailure());
            await expect(qqRecommendations.getDailySongs!()).rejects.toMatchObject({ httpStatus: 502 });
        });
    });

    describe('私人 FM', () => {
        // 批内去重；跨批的重复由续歌的地方按队列去掉（utils/fmQueue），这里不记跨批的状态。
        it('hands out a batch without repeats inside it, and keeps no memory across batches', async () => {
            requestMock
                .mockResolvedValueOnce({ code: 200, songs: [song('a', 1), song('b', 2), song('a', 1)] })
                .mockResolvedValueOnce({ code: 200, songs: [song('b', 2), song('c', 3)] });

            const first = await qqRecommendations.getPersonalFm!();
            const second = await qqRecommendations.getPersonalFm!();

            expect(first.map(item => item.qqMid)).toEqual(['a', 'b']);
            expect(second.map(item => item.qqMid)).toEqual(['b', 'c']);
            expect(requestMock.mock.calls).toEqual([['user_personal_fm', { page: 1 }], ['user_personal_fm', { page: 2 }]]);
        });

        it('空批和失败不推进，有歌后从第 100 页回到第 1 页', async () => {
            requestMock.mockRejectedValueOnce(upstreamFailure()).mockResolvedValueOnce({ songs: [] })
                .mockResolvedValue({ songs: [song('a', 1)] });
            for (let i = 0; i < 103; i++) await qqRecommendations.getPersonalFm!();
            const pages = requestMock.mock.calls.map(([, params]) => params.page);
            expect(pages.slice(0, 4)).toEqual([1, 1, 1, 2]);
            expect(pages.slice(-2)).toEqual([100, 1]);
        });

        it('旧版后端的 404 回退到猜你喜欢，422 则不重发', async () => {
            requestMock.mockRejectedValueOnce(missingRoute()).mockResolvedValueOnce({ songs: [song('old', 1)] })
                .mockRejectedValueOnce(emptyAnswer());
            expect((await qqRecommendations.getPersonalFm!())[0].qqMid).toBe('old');
            await expect(qqRecommendations.getPersonalFm!()).resolves.toEqual([]);
            expect(requestMock.mock.calls.map(([op]) => op)).toEqual(['user_personal_fm', 'user_guess_you_like', 'user_personal_fm']);
            expect(requestMock).toHaveBeenLastCalledWith('user_personal_fm', { page: 1 });
        });

        it('切账号后迟到的旧批次不交出也不推进新账号页码', async () => {
            let finish!: (response: unknown) => void;
            requestMock.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
                .mockResolvedValue({ songs: [song('new', 2)] });
            const old = qqRecommendations.getPersonalFm!();
            resetQqPersonalFmPage();
            finish({ songs: [song('old', 1)] });
            await expect(old).resolves.toEqual([]);
            await qqRecommendations.getPersonalFm!();
            expect(requestMock).toHaveBeenLastCalledWith('user_personal_fm', { page: 1 });
        });

        it('旧版回退请求也受换号保护，同页并发只推进一次', async () => {
            let finish!: (response: unknown) => void;
            requestMock.mockRejectedValueOnce(missingRoute()).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
                .mockResolvedValue({ songs: [song('new', 2)] });
            const old = qqRecommendations.getPersonalFm!();
            await Promise.resolve();
            expect(requestMock).toHaveBeenLastCalledWith('user_guess_you_like');
            resetQqPersonalFmPage();
            finish({ songs: [song('old', 1)] });
            await expect(old).resolves.toEqual([]);
            await Promise.all([qqRecommendations.getPersonalFm!(), qqRecommendations.getPersonalFm!()]);
            await qqRecommendations.getPersonalFm!();
            expect(requestMock).toHaveBeenLastCalledWith('user_personal_fm', { page: 2 });
        });

        // 与波点的 FM 一样：上游拒绝（22006）只是这次没有歌，不让首页电台整块失败。
        it('turns a failed batch into no songs', async () => {
            requestMock.mockRejectedValueOnce(upstreamFailure());
            await expect(qqRecommendations.getPersonalFm!()).resolves.toEqual([]);
            expect(console.warn).toHaveBeenCalledWith('[QQProvider] personal-fm:failed', expect.objectContaining({ name: 'OnlineProviderError' }));
        });
    });

    describe('猜你喜欢、历史日推、听歌排行', () => {
        const station = 'guess-you-like';
        const modes = {
            primaryModes: [{ name: '熟悉模式', poolId: 30 }, { name: '探索', poolId: 31 }, { name: '默认', cover: 'radio.jpg' }],
            scenes: [{ name: '粤语', poolId: 4 }, { name: 'R&B', poolId: 3 }, { name: '助眠', poolId: 2 }, { name: '放松', poolId: 1 }],
            recommended: [{ name: '熟悉', poolId: 30 }, { name: '更多', poolId: 5 }],
        };
        it('按模式目录对场景分组去重，默认池、熟悉、探索、场景与私人 FM 互不干扰', async () => {
            requestMock.mockResolvedValueOnce(modes).mockResolvedValue({ songs: [song('one', 1)] });
            const catalog = await qqRecommendations.getPersonalFmCatalog!(station);
            expect(catalog.categories.map(item => item.id)).toEqual(['mood', 'activity', 'genre', 'language', 'suggested']);
            expect(catalog.scenes.map(item => item.id)).toEqual(['1', '2', '3', '4', '5']);
            for (const mode of ['DEFAULT', 'FAMILIAR', 'EXPLORE', 'SCENE_RCMD']) {
                await qqRecommendations.getPersonalFm!({ station, mode, submode: '3' });
            }
            await qqRecommendations.getPersonalFm!();
            expect(requestMock.mock.calls.slice(1)).toEqual([
                ...['1000', '30', '31', '3'].map(pool => ['user_guess_you_like_tracks', { pool }]),
                ['user_personal_fm', { page: 1 }],
            ]);
        });

        it('模式无歌则读默认推荐，换号后不再为旧批次补发默认请求', async () => {
            requestMock.mockResolvedValueOnce({ songs: [] }).mockResolvedValueOnce({ songs: [song('fallback', 1)] });
            expect((await qqRecommendations.getPersonalFm!({ station }))[0].qqMid).toBe('fallback');
            requestMock.mockResolvedValueOnce({ songs: [] });
            const old = qqRecommendations.getPersonalFm!({ station });
            resetQqPersonalFmPage();
            await expect(old).resolves.toEqual([]);
            expect(requestMock).toHaveBeenCalledTimes(3);
        });

        it('模式目录缺失时不展示无效电台卡，稍后可以重新加载', async () => {
            requestMock.mockResolvedValueOnce({ playlists: [] }).mockResolvedValueOnce({})
                .mockResolvedValueOnce({ playlists: [] }).mockResolvedValueOnce(modes);
            await expect(qqRecommendations.getRecommendedCollections!(8)).resolves.toEqual([]);
            const cards = await qqRecommendations.getRecommendedCollections!(8);
            expect(cards[0].personalFm?.station).toBe('guess-you-like');
        });

        it('只显示有数据的周榜，读取顺序与播放次数保留，跨账号旧卡不能继续读取', async () => {
            useOnlineProviderAccountStore.getState().updateAccount('qq', { user: { id: 'sample', nickname: '示例' } });
            requestMock.mockImplementation(async (operation, params) => {
                if (operation === 'user_guess_you_like_modes') return modes;
                if (operation === 'user_listening_rank') return { items: params.range === 'week'
                    ? [{ track: song('x', 4), listenCount: 5 }, { track: song('y', 2), listenCount: 0 }] : [] };
                return { playlists: [] };
            });
            const [radio, week, ...others] = await qqRecommendations.getRecommendedCollections!(12);
            expect(radio.personalFm).toEqual({ station, mode: 'DEFAULT', scene: null });
            expect(week).toMatchObject({ id: 'listening-rank-week-sample', trackCount: 2 });
            expect(others).toEqual([]);
            const first = await getQqListTracks(week, 1, 0);
            expect(first).toMatchObject({ items: [{ qqMid: 'x', listenCount: 5 }], total: 2, nextOffset: 1, hasMore: true });
            expect(await getQqListTracks(week, 1, 1)).toMatchObject({ items: [{ qqMid: 'y', listenCount: 0 }], hasMore: false });
            expect(requestMock.mock.calls.filter(([op]) => op === 'user_listening_rank')).toHaveLength(2);
            useOnlineProviderAccountStore.getState().clearAccount('qq');
            await expect(getQqListTracks(week, 1, 0)).rejects.toMatchObject({ code: 'auth-required' });
        });

        it('只请求上游实际给出的历史日期对应的歌曲', async () => {
            requestMock.mockResolvedValueOnce({ dates: ['2026-09-04', '', '2026-09-01', 2] })
                .mockResolvedValueOnce({ songs: [song('d', 1)] });
            await expect(qqRecommendations.getHistoryDates!()).resolves.toEqual(['2026-09-04', '2026-09-01']);
            await expect(qqRecommendations.getHistorySongs!('2026-09-01')).resolves.toMatchObject([{ qqMid: 'd' }]);
            expect(requestMock).toHaveBeenLastCalledWith('user_daily_history', { date: '2026-09-01' });
        });
    });

    describe('账号写入', () => {
        it('只用数字歌曲 ID 发一次不喜欢，未确认不视为成功', async () => {
            await expect(qqRecommendations.dislikeSong!('mid')).rejects.toMatchObject({ code: 'invalid-response' });
            requestMock.mockResolvedValueOnce({ accepted: true, verified: false }).mockResolvedValueOnce({ accepted: false });
            await expect(qqRecommendations.dislikeSong!(84)).resolves.toEqual({ removed: true });
            expect(requestMock).toHaveBeenCalledExactlyOnceWith('user_blacklist_add', {}, { songs: ['84'] });
            await expect(qqRecommendations.dislikeSong!(84)).rejects.toMatchObject({ code: 'invalid-response' });
        });

        it('写入后读回失败时区分已接受的歌曲与待核对的偏好，均不重送', async () => {
            const error = new OnlineProviderError('network', 'read failed', 'qq', { writeAttempted: true, accepted: true }, 502);
            requestMock.mockRejectedValue(error);
            await expect(qqRecommendations.dislikeSong!(9)).resolves.toEqual({ removed: true });
            await expect(qqRecommendations.saveRecommendationPreferences!({ '10008': 25 })).resolves.toEqual({ confirmed: false });
            expect(requestMock).toHaveBeenCalledTimes(2);
        });

        it('账号偏好保留平台顺序，熟悉度与情绪用三档，比例项只提交改动', async () => {
            requestMock.mockResolvedValueOnce({ profiles: [
                { key: '10008', score: 39 }, { key: '10009', score: 89 }, { key: '10007', score: 0 }, { key: 'bad' },
            ] }).mockResolvedValueOnce({ verified: true });
            expect(await qqRecommendations.getRecommendationPreferences!()).toMatchObject([
                { kind: 'choice', value: 25 }, { kind: 'choice', value: 75 }, { kind: 'ratio', value: 1, defaultValue: 50 },
            ]);
            await expect(qqRecommendations.saveRecommendationPreferences!({ '10007': 60 })).resolves.toEqual({ confirmed: true });
            expect(requestMock).toHaveBeenLastCalledWith('user_recommendation_preferences_update', {}, { profiles: [{ key: '10007', score: 60 }] });
            await expect(qqRecommendations.saveRecommendationPreferences!({ '10007': 1.5 })).rejects.toMatchObject({ code: 'invalid-response' });
            expect(requestMock).toHaveBeenCalledTimes(2);
        });

        it('无登录态不发日推、私人 FM、场景与偏好写入请求', async () => {
            transportState.hasSession = false;
            await expect(qqRecommendations.getPersonalFm!()).resolves.toEqual([]);
            await expect(qqRecommendations.getPersonalFm!({ station: 'guess-you-like' })).resolves.toEqual([]);
            await expect(qqRecommendations.getHistoryDates!()).resolves.toEqual([]);
            await expect(qqRecommendations.dislikeSong!(1)).rejects.toMatchObject({ code: 'auth-required' });
            await expect(qqRecommendations.saveRecommendationPreferences!({ '10008': 75 })).rejects.toMatchObject({ code: 'auth-required' });
            expect(requestMock).not.toHaveBeenCalled();
        });
    });

    describe('recommended playlists', () => {
        beforeEach(() => { transportState.hasSession = false; });
        const PLAYLIST = {
            tid: 90001,
            title: '示例歌单',
            desc: '示例简介',
            picurl: 'https://img.example.test/cover.jpg',
            songnum: 30,
            play_cnt: 4321,
            creator: { uin: 'demo-creator', encrypt_uin: 'demo-encrypted-id', nick: '示例创建者' },
        };

        it('reads the playlists with their description, play count and creator, anonymously when signed out', async () => {
            requestMock.mockResolvedValueOnce({ code: 200, playlists: [PLAYLIST, { tid: 0, title: '' }], more: true });

            const collections = await qqRecommendations.getRecommendedCollections!(35);

            expect(requestMock).toHaveBeenCalledWith('recommend_playlists', { limit: 35 });
            expect(collections).toEqual([{
                providerId: 'qq',
                id: 90001,
                name: '示例歌单',
                type: 'playlist',
                coverUrl: 'https://img.example.test/cover.jpg',
                description: '示例简介',
                trackCount: 30,
                playCount: 4321,
                creator: { id: 'demo-encrypted-id', nickname: '示例创建者' },
                providerData: { tid: 90001 },
            }]);
        });

        it('clamps the page size to what the backend accepts', async () => {
            requestMock.mockResolvedValue({ code: 200, playlists: [] });
            await qqRecommendations.getRecommendedCollections!(500);
            await qqRecommendations.getRecommendedCollections!(0);
            expect(requestMock.mock.calls.map(call => call[1])).toEqual([{ limit: 60 }, { limit: 1 }]);
        });

        // 首页三块推荐一起取：推荐歌单失败不该把 FM 与日推一起拖下去。
        it('degrades to no playlists when the request fails', async () => {
            requestMock.mockRejectedValueOnce(upstreamFailure()).mockRejectedValueOnce(emptyAnswer());
            await expect(qqRecommendations.getRecommendedCollections!(10)).resolves.toEqual([]);
            await expect(qqRecommendations.getRecommendedCollections!(10)).resolves.toEqual([]);
            expect(console.warn).toHaveBeenCalledTimes(1);
        });
    });
});
