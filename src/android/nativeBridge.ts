import { Capacitor, registerPlugin } from '@capacitor/core';
import type { PluginListenerHandle } from '@capacitor/core';

// Android 专用设备边界；普通 Web 和 Electron 不安装任何原生行为。
export const isAndroidCar = (): boolean => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
let resumeEligible = false;
let explicitLaunchPending = false;
/** 原生续播与人工新启动分开记录，暂停快照只在这一次人工启动中允许自动播放。 */
export const setAndroidResumeEligibility = (eligible: boolean, explicitLaunch = false): void => {
    resumeEligible = eligible;
    explicitLaunchPending = explicitLaunch;
};
/** 启动意图只供首次会话恢复消费，页面重挂或恢复失败不能重复强制起播。 */
export const canResumeAndroidOnLaunch = (): boolean => {
    const explicitLaunch = explicitLaunchPending;
    explicitLaunchPending = false;
    return !isAndroidCar() || explicitLaunch || resumeEligible;
};

export interface NativePlaybackState {
    backend?: 'media3' | 'youtube-official';
    deckId: string;
    requestId: string;
    source: string;
    position: number;
    duration: number;
    buffered: number;
    playing: boolean;
    ended: boolean;
    playWhenReady?: boolean;
    playbackState?: number;
    suppressionReason?: number;
    playWhenReadyChangeReason?: number;
    buffering?: boolean;
    stateSequence?: number;
    resumeEligible?: boolean;
    error?: { code?: string | number; message?: string } | string | null;
    context?: Record<string, unknown>;
}

export interface CarPreferences { autoStart: boolean; showOnStart: boolean; autoResume: boolean }
export interface CarCacheInfo { bytes: number; limitBytes: number }
/** 下载地址由原生端从版本号生成，不允许网页传入网址或文件路径。 */
export interface CarUpdatePackage { version: string; size: number; sha256: string }
export interface CarDeviceInfo {
    sdkInt: number;
    webViewVersion: string;
    versionName: string;
    versionCode?: number;
    manufacturer: string;
    model: string;
    abis: string[];
    width: number;
    height: number;
    density: number;
}

export interface NativeLocalTrack {
    uri: string;
    name: string;
    title: string;
    artist?: string;
    album?: string;
    duration: number;
    size: number;
    mimeType: string;
    lastModified: number;
    relativePath: string;
    lyricText?: string;
    lyricFormat?: 'lrc' | 'vtt' | 'ttml';
}

export interface NativeLoadRequest {
    deckId: string;
    requestId: string;
    source: string;
    position: number;
    playWhenReady: boolean;
    loop: boolean;
    context?: Record<string, unknown>;
}

/** 私有协议宿主只返回业务结果，凭据与签名密钥不进入公开桥。 */
export type PlatformMusicResult = { ok: true; data: unknown } | {
    ok: false;
    error: { code: string; message: string; stage?: string; upstreamCode?: string };
};
export type PlatformMusicProvider = 'qishui' | 'bodian';

/** 只暴露车机实际需要的原生能力，不模拟 Electron 的桌面接口。 */
export interface FoliaCarPlugin {
    getAiSettings(): Promise<import('./aiSettings').AndroidAiSettings>;
    saveAiSettings(options: { settings: Record<string, unknown>; clearKey?: string }): Promise<import('./aiSettings').AndroidAiSettings>;
    requestAi(options: { url: string; method: 'GET' | 'POST'; protocol: 'openai' | 'gemini' | 'anthropic'; keyName: string; apiKey?: string; data?: object }): Promise<{ status: number; data: unknown }>;
    requestPlatformMusic(options: { provider: PlatformMusicProvider; operation: string; params?: Record<string, unknown> }): Promise<PlatformMusicResult>;
    rawMusicRequest(options: { url: string; method?: string; headers?: Record<string, string>; data?: unknown; dataType?: string; file?: unknown; disableRedirects?: boolean; connectTimeout?: number; readTimeout?: number }): Promise<{ status: number; headers: Record<string, string | string[]>; data: string; url: string }>;
    load(request: NativeLoadRequest): Promise<NativePlaybackState>;
    play(options: { deckId: string }): Promise<unknown>;
    pause(options: { deckId: string; requestId?: string }): Promise<unknown>;
    seek(options: { deckId: string; position: number }): Promise<unknown>;
    setVolume(options: { volume: number; muted: boolean }): Promise<unknown>;
    setLoop(options: { loop: boolean }): Promise<unknown>;
    getState(): Promise<NativePlaybackState>;
    consumeAppLaunch(): Promise<{ explicitLaunch: boolean }>;
    setNext(options: { source: string; requestId: string; deckId?: string; title?: string; artist?: string; album?: string; artwork?: string; context?: Record<string, unknown> }): Promise<unknown>;
    setMetadata(options: { title: string; artist: string; album: string; artwork?: string }): Promise<unknown>;
    getPreferences(): Promise<CarPreferences>;
    setPreferences(options: Partial<CarPreferences>): Promise<CarPreferences>;
    getDeviceInfo(): Promise<CarDeviceInfo>;
    downloadCarUpdate(options: CarUpdatePackage): Promise<void>;
    installCarUpdate(options: CarUpdatePackage): Promise<{ permissionRequired: boolean }>;
    /** 由用户在系统文档选择器确认保存位置，取消时返回 saved=false。 */
    saveJsonDocument(options: { name: string; json: string }): Promise<{ saved: boolean }>;
    pickDirectory(): Promise<{ uri: string; name?: string }>;
    scanDirectory(options: { uri: string }): Promise<{ rootName: string; songs: NativeLocalTrack[] }>;
    getCacheInfo(): Promise<CarCacheInfo>;
    clearCache(): Promise<CarCacheInfo>;
    /** 按已归属的在线歌曲分片统计，排除没有平台信息的临时转存文件。 */
    getProviderCacheUsage(): Promise<Record<string, number>>;
    /** 返回需要同步保留网页缓存的活动歌曲键，不跨桥传递原生文件或网络地址。 */
    clearProviderCache(options: { providerId: string }): Promise<{ protectedSongs: string[] }>;
    writeAudioChunk(options: { id: string; data: string; append: boolean; complete: boolean }): Promise<{ source: string }>;
    removeAudioFile(options: { source: string }): Promise<unknown>;
    getCachedSource(options: { cacheKey: string }): Promise<{ source: string | null; complete: boolean }>;
    addListener(event: 'playbackState', listener: (state: NativePlaybackState) => void): Promise<PluginListenerHandle>;
    addListener(event: 'mediaAction', listener: (event: { action: string }) => void): Promise<PluginListenerHandle>;
    addListener(event: 'directoryScan', listener: (event: { scanned: number; songs?: NativeLocalTrack[] }) => void): Promise<PluginListenerHandle>;
    addListener(event: 'carUpdateProgress', listener: (event: { version: string; percent: number }) => void): Promise<PluginListenerHandle>;
}

export const FoliaCar = registerPlugin<FoliaCarPlugin>('FoliaCar');
