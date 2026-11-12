import { isAndroidCar, FoliaCar, setAndroidResumeEligibility } from './nativeBridge';
import { installGlobalVisualizerFrameRateLimiter } from '../utils/frameRateLimiter';
import './car.css';
import { rememberNativePlayback } from './cache';

// Android 专用启动装配；默认值必须先于原有 store 的模块初始化写入。
export async function installAndroid(): Promise<void> {
    if (!isAndroidCar()) return;
    document.documentElement.dataset.foliaCar = 'true';
    const defaults: Record<string, string> = {
        visualizer_frame_rate: '30', visualizer_mode: 'classic', disable_home_dynamic_background: 'true',
        library_suite: 'grid',
        always_show_track_switch_buttons: 'true',
        hide_player_translation_subtitle: 'true', disable_visualizer_geometric_background: 'true',
        folia_enable_media_cache: 'true', folia_media_cache_limit_gb: '1',
        folia_auto_play_on_launch: 'false', follow_system_theme: 'true',
    };
    for (const [key, value] of Object.entries(defaults)) if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
    const { installAndroidBackNavigation } = await import('./backNavigation');
    installAndroidBackNavigation();
    installGlobalVisualizerFrameRateLimiter();
    const { useCarSettingsStore } = await import('../stores/useCarSettingsStore');
    await useCarSettingsStore.getState().initialize();
    // 启动即恢复加密AI设置的可用状态；不等待用户先打开设置，也不输出密钥。
    const { readAndroidAiSettings } = await import('./aiSettings');
    await readAndroidAiSettings().catch(() => console.warn('[AndroidAI] 启动读取配置失败，可在设置中重试'));
    const [{ installAndroidMediaSession, installAndroidNextTrack }, { getFromCache }, { persistPlaybackCache }, { getPlaybackSongKey }] = await Promise.all([
        import('./playbackBridge'), import('../services/db'),
        import('../components/app/playback/persistPlaybackCache'), import('../utils/appPlaybackGuards'),
    ]);
    const snapshot = await FoliaCar.getState();
    // Activity 的一次性人工启动标记不随网页重载重建；开机拉起窗口也不产生此标记。
    const { explicitLaunch } = await FoliaCar.consumeAppLaunch().catch(error => {
        console.warn('[AndroidPlayback] 读取人工启动意图失败，保留原生续播限制', error);
        return { explicitLaunch: false };
    });
    setAndroidResumeEligibility(snapshot.resumeEligible ?? Boolean(snapshot.playWhenReady ?? snapshot.playing), explicitLaunch);
    rememberNativePlayback(snapshot);
    const nativeSong = snapshot.context?.song;
    if (nativeSong && typeof nativeSong === 'object' && 'id' in nativeSong && 'name' in nativeSong && snapshot.source) {
        const song = nativeSong as import('../types').SongResult;
        const recordedSong = await getFromCache<import('../types').SongResult>('last_song');
        const queue = await getFromCache<import('../types').SongResult[]>('last_queue') ?? [];
        if (!queue.some(item => getPlaybackSongKey(item) === getPlaybackSongKey(song))) queue.push(song);
        // 仍在原生发声的曲目优先；不让网页恢复记录将它切回退后台前的旧曲。
        if (recordedSong || snapshot.resumeEligible || snapshot.playWhenReady || snapshot.playing) await persistPlaybackCache(song, queue);
    }
    await installAndroidMediaSession();
    installAndroidNextTrack();
    void FoliaCar.getDeviceInfo().then(info => console.info('[Android] 设备兼容信息', { sdk: info.sdkInt, webView: info.webViewVersion, abis: info.abis })).catch(error => console.warn('[Android] 读取设备信息失败', error));
}
