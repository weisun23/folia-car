// 手机／PC 协议最小匿名探针：仅报告响应状态、曲目数量和时长，不读取账号或输出媒体地址。
// 从仓库根目录执行：node test/manual/qishuiAppProtocolProbe.mjs（需要 Node.js 24 和网络）。
const memberTrackId = '7501674235158431760';
// 仅使用公开的应用参数，不复制其他设备的标识、登录态或捕获的签名。
const appContext = new URLSearchParams({ aid: '386088', app_name: 'luna', version_name: '19.8.0',
    version_code: '100198030', manifest_version_code: '100198030', update_version_code: '100198030',
    device_platform: 'android', os: 'android', package: 'com.luna.music', channel: 'official', language: 'zh', is_car_play: '0' });
const probes = [
    { name: 'app-player-control', url: 'https://beta-luna.douyin.com/luna/media-player', body: {
        media_id: '7676337516358617115', media_type: 'track', queue_type: '', enable_refresh_api: false, enable_dash: true,
    } },
    { name: 'app-player-member', url: 'https://beta-luna.douyin.com/luna/media-player', body: {
        media_id: memberTrackId, media_type: 'track', queue_type: '', enable_refresh_api: false, enable_dash: true,
    } },
    ...['https://beta-luna.douyin.com', 'https://api.qishui.com'].map((base, index) => ({
        name: `app-player-context-${index + 1}`, url: `${base}/luna/media-player?${appContext}`,
        userAgent: 'com.luna.music/100198030 (Linux; U; Android 14; zh_CN)',
        body: { media_id: '7676337516358617115', media_type: 'track', queue_type: '', enable_refresh_api: false, enable_dash: true },
    })),
    { name: 'app-public-playlist', url: 'https://beta-luna.douyin.com/luna/playlist/detail', body: {
        playlist_id: '7096700219496368135', count: 20, cursor: '',
    } },
    { name: 'h5-member', url: `https://beta-luna.douyin.com/luna/h5/seo_track?track_id=${memberTrackId}&device_platform=web` },
    { name: 'pc-member', url: 'https://api.qishui.com/luna/pc/track_v2?aid=386088&app_name=luna_pc&device_platform=windows&channel=pc', body: {
        track_id: memberTrackId, media_type: 'track', queue_type: 'favorite_track_playlist', scene_name: 'library',
    } },
];

/** 独立验证公开端点；业务拒绝保留原码，不把 HTTP 200 或曲目总时长当作整曲可播。 */
async function probe(item) {
    try {
        const response = await fetch(item.url, {
            method: item.body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(15000),
            headers: { 'user-agent': item.userAgent ?? (item.name.startsWith('pc-') ? 'LunaPC/3.0.0(290101097)' : 'Luna/19.1.0 Android'),
                ...(item.body ? { 'content-type': 'application/json; charset=utf-8' } : {}) },
            ...(item.body ? { body: JSON.stringify(item.body) } : {}),
        });
        const text = await response.text();
        let data;
        try { data = JSON.parse(text); } catch { /* 空正文也是需要保留的接口结果。 */ }
        let model;
        try { model = JSON.parse(data?.track_player?.video_model ?? 'null'); } catch { /* 不暴露模型原文。 */ }
        return {
            name: item.name, http: response.status, bytes: Buffer.byteLength(text), json: data !== undefined,
            statusCode: data?.status_code ?? data?.status_info?.code ?? data?.code,
            statusMessage: typeof data?.status_info?.status_msg === 'string' ? data.status_info.status_msg.slice(0, 160) : undefined,
            tracks: data?.media_resources?.length ?? 0, playerInfos: data?.player_infos?.length ?? 0,
            trackDurationMs: data?.seo_track?.track?.duration,
            previewDurationMs: data?.seo_track?.track?.preview?.duration_ms ?? data?.seo_track?.track?.preview?.duration,
            issuedModelDurationSeconds: model?.video_duration,
        };
    } catch (error) {
        // 异常仅保留类别；HTTP 客户端的错误对象可能包含地址或请求上下文。
        return { name: item.name, failed: true, kind: error.name, networkCode: error.cause?.code };
    }
}

const results = await Promise.all(probes.map(probe));
console.log(JSON.stringify({ at: new Date().toISOString(), authenticated: false, results }, null, 2));
if (results.some(result => result.failed)) process.exitCode = 1;
