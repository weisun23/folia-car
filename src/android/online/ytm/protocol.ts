import catalog from '../../../../electron/ytm/catalog.cjs';
import { OnlineProviderError } from '../../../types/onlineMusic';
import type { YtmBridgeResult, YtmOperation, YtmParams } from '../../../services/onlineMusic/ytm/ytmTransport';
import { androidFetch } from '../nativeHttp';
import { officialYoutubeSource } from './source';

// 使用现有 youtubei.js 浏览器入口和官方已有目录归一化；从不取流、登录或执行远程播放器代码。
type YoutubeModule = typeof import('youtubei.js/web');
const sessions = new Map<string, Promise<import('youtubei.js/web').Innertube>>();
const PUBLIC_OPERATIONS = new Set(['search_songs', 'search_albums', 'search_playlists', 'song_detail', 'song_detail_en', 'song_detail_zh', 'album', 'artist', 'public_playlist', 'playlist', 'lyrics', 'mix']);
const PUBLIC_HOSTS = new Set(['music.youtube.com', 'www.youtube.com', 'youtubei.googleapis.com']);

/** 库默认会传 credentials:include；匿名目录在这里明确覆盖并剥离所有账号授权头。 */
const publicFetch: typeof fetch = async (input, init) => {
    const target = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url);
    if (target.protocol !== 'https:' || target.username || target.password || target.port && target.port !== '443'
        || !PUBLIC_HOSTS.has(target.hostname) || !(target.pathname.startsWith('/youtubei/v1/') || target.pathname === '/sw.js_data')) {
        throw new Error('Only public YouTube metadata endpoints are allowed');
    }
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    for (const name of ['Cookie', 'Cookie2', 'Authorization', 'Proxy-Authorization', 'X-Goog-Authuser', 'X-Goog-PageId']) headers.delete(name);
    return androidFetch(input, { ...init, headers, credentials: 'omit', redirect: 'manual' });
};

const library = async (): Promise<YoutubeModule> => {
    const module = await import('youtubei.js/web');
    module.Platform.shim.eval = async () => { throw new Error('Remote player execution is disabled in Android public catalog'); };
    module.Parser.setParserErrorHandler(() => {});
    return module;
};

const guestSession = (lang: string) => {
    let session = sessions.get(lang);
    if (!session) {
        session = library().then(({ Innertube }) => Innertube.create({ lang, fetch: publicFetch, retrieve_player: false,
            generate_session_locally: true, enable_session_cache: false, retrieve_innertube_config: false }));
        sessions.set(lang, session);
        session.catch(() => { if (sessions.get(lang) === session) sessions.delete(lang); });
    }
    return session;
};

const requiredId = (value: string | undefined, pattern: RegExp): string => {
    if (!value || !pattern.test(value)) throw new OnlineProviderError('invalid-response', 'Invalid YouTube catalog identifier', 'ytm');
    return value;
};

/** 仅允许公开目录操作；返回值沿用桌面桥的业务数据结构。 */
export async function requestAndroidYtm(operation: YtmOperation, params: YtmParams = {}): Promise<YtmBridgeResult> {
    try {
        if (operation === 'login_status') return { ok: true, data: null };
        if (operation === 'logout') return { ok: true, data: true };
        if (operation === 'played_as') return { ok: true, data: { song: null } };
        if (operation === 'audio') {
            const id = requiredId(params.id, /^[A-Za-z0-9_-]{11}$/);
            return { ok: true, data: { url: officialYoutubeSource(id), route: 'official-foreground', level: 'standard' } };
        }
        if (!PUBLIC_OPERATIONS.has(operation)) {
            return { ok: false, error: { code: 'unsupported', message: 'Android YouTube uses the official foreground player; private libraries and Google sign-in are unavailable' } };
        }
        if (params.continuation !== undefined && (!params.continuation || params.continuation.length > 8192)) {
            throw new OnlineProviderError('invalid-response', 'Invalid YouTube page token', 'ytm');
        }
        const lang = operation === 'song_detail_zh' ? 'zh-CN' : 'en';
        const [guest, { YTNodes }] = await Promise.all([guestSession(lang), library()]);
        let data: unknown;
        switch (operation) {
            case 'search_songs': case 'search_albums': case 'search_playlists': {
                if (!params.continuation && (!params.query?.trim() || params.query.length > 200)) {
                    throw new OnlineProviderError('invalid-response', 'Search query is missing or too long', 'ytm');
                }
                // 三类公开搜索复用匿名会话与同一张结果列表，续页仅发送平台给出的游标。
                const type = operation === 'search_albums' ? 'album' : operation === 'search_playlists' ? 'playlist' : 'song';
                const shelf = params.continuation
                    ? (await guest.actions.execute('/search', { continuation: params.continuation, client: 'YTMUSIC', parse: true })).continuation_contents
                    : (await guest.music.search(params.query!.trim(), { type })).contents?.find(section => section.type === 'MusicShelf');
                const rows = shelf && 'contents' in shelf && Array.isArray(shelf.contents) ? shelf.contents : [];
                const continuation = shelf && 'continuation' in shelf && typeof shelf.continuation === 'string' ? shelf.continuation : undefined;
                const normalize = type === 'album' ? catalog.albumFromSearchItem
                    : type === 'playlist' ? catalog.playlistFromSearchItem : catalog.songFromListItem;
                data = { items: rows.map(item => normalize(item)).filter(Boolean), ...(continuation ? { continuation } : {}) };
                break;
            }
            case 'song_detail': case 'song_detail_en': case 'song_detail_zh': {
                const id = requiredId(params.id, /^[A-Za-z0-9_-]{11}$/);
                const page = await guest.actions.execute('/next', { videoId: id, client: 'YTMUSIC', parse: true });
                const row = page.contents_memo?.getType(YTNodes.PlaylistPanelVideo)?.find(item => item.video_id === id);
                const song = catalog.songFromQueueItem(row);
                if (song) delete song.officialVideo;
                data = song;
                break;
            }
            case 'album': {
                const id = requiredId(params.id, /^MPRE[A-Za-z0-9_-]{1,240}$/);
                data = catalog.albumFromPage(await guest.music.getAlbum(id), id);
                break;
            }
            case 'artist': {
                const id = requiredId(params.id, /^UC[A-Za-z0-9_-]{1,240}$/);
                const { albumShelves, ...artist } = catalog.artistFromPage(await guest.music.getArtist(id), id);
                data = { ...artist, albums: albumShelves.flatMap((shelf: { items: unknown[] }) => shelf.items) };
                break;
            }
            case 'playlist': case 'public_playlist': {
                const id = requiredId(params.id, /^[A-Za-z0-9_-]{1,240}$/);
                if (id === 'LM') throw new OnlineProviderError('unsupported', 'Private YouTube libraries are unavailable on Android', 'ytm');
                const page = await guest.actions.execute('/browse', { ...(params.continuation ? { continuation: params.continuation } : { browseId: `VL${id}` }), client: 'YTMUSIC', parse: true });
                const shelf = page.contents_memo?.getType(YTNodes.MusicPlaylistShelf)?.[0];
                const appended = page.on_response_received_actions?.find(action => action.is(YTNodes.AppendContinuationItemsAction));
                const rows = params.continuation ? appended?.as(YTNodes.AppendContinuationItemsAction).contents ?? [] : shelf?.contents ?? [];
                const continuationRow = rows.find(row => row.is(YTNodes.ContinuationItem));
                const continuation = continuationRow?.as(YTNodes.ContinuationItem).endpoint?.payload?.token ?? shelf?.continuation;
                data = { items: rows.map(item => catalog.songFromListItem(item)).filter(Boolean), ...(continuation ? { continuation } : {}) };
                break;
            }
            case 'lyrics': {
                const id = requiredId(params.id, /^[A-Za-z0-9_-]{11}$/);
                const watch = await guest.actions.execute('/next', { videoId: id, client: 'YTMUSIC', parse: false });
                const browseId = catalog.lyricsBrowseId(watch.data);
                if (!browseId) { data = null; break; }
                const response = await publicFetch('https://music.youtube.com/youtubei/v1/browse?prettyPrint=false', { method: 'POST',
                    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ context: { client: { clientName: 'ANDROID_MUSIC', clientVersion: '7.21.50' } }, browseId }) });
                if (!response.ok) throw new OnlineProviderError('network', 'YouTube public lyrics request failed', 'ytm');
                const mainText = catalog.lrcFromLyricsPage(await response.json());
                data = mainText ? { mainText } : null;
                break;
            }
            case 'mix': {
                const playlistId = requiredId(params.id, /^[A-Za-z0-9_-]{1,240}$/);
                const videoId = params.videoId ? requiredId(params.videoId, /^[A-Za-z0-9_-]{11}$/) : undefined;
                const page = await guest.actions.execute('/next', { playlistId, ...(videoId ? { videoId } : {}), client: 'YTMUSIC', parse: true });
                data = { items: (page.contents_memo?.getType(YTNodes.PlaylistPanelVideo) ?? []).map(catalog.songFromQueueItem).filter(Boolean) };
                break;
            }
        }
        return { ok: true, data };
    } catch (error) {
        return { ok: false, error: { code: error instanceof OnlineProviderError ? error.code : 'network',
            message: error instanceof OnlineProviderError ? error.message : 'YouTube Music public request failed' } };
    }
}
