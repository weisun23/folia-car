import { create } from 'zustand';
import { FoliaCar, isAndroidCar } from '../android/nativeBridge';
import { useAudioSettingsStore } from './useAudioSettingsStore';
import { getStoredString, setStoredString } from './storagePrimitives';

// Android 原生偏好与官方音频设置之间的唯一同步入口；普通 Web 不安装订阅。
type CarPreferences = Awaited<ReturnType<typeof FoliaCar.getPreferences>>;
type CarCacheInfo = Awaited<ReturnType<typeof FoliaCar.getCacheInfo>>;
type CarDeviceInfo = Awaited<ReturnType<typeof FoliaCar.getDeviceInfo>>;
type CarSettingsState = {
    /** 仅调整相对尺寸，不缩小固定的车机触控目标。 */
    uiScale: number;
    setUiScale: (percent: number) => void;
    /** 本机图库加载并发，与原生音频及启动偏好独立。 */
    coverLoadConcurrency: number;
    /** 保存 1～16 的并发上限；在途任务完成后按新值补位。 */
    setCoverLoadConcurrency: (value: number) => void;
    preferences: Pick<CarPreferences, 'autoStart' | 'showOnStart'> | null;
    cacheInfo: CarCacheInfo | null;
    deviceInfo: CarDeviceInfo | null;
    errors: { preferences: boolean; cache: boolean; device: boolean };
    saving: boolean;
    refreshing: boolean;
    clearing: boolean;
    /** 启动层必须等待原生续播恢复后再挂载官方播放恢复流程。 */
    initialize: () => Promise<void>;
    setPreferences: (patch: Partial<CarPreferences>) => Promise<boolean>;
    /** 仅手动打开设置或刷新时读取诊断和缓存，不轮询设备。 */
    refreshInfo: () => Promise<void>;
    clearCache: () => Promise<void>;
    dispose: () => void;
};

/** 已发布的本机封面队列设置键，独立于账号及跨设备外观配置。 */
const COVER_LOAD_CONCURRENCY_KEY = 'car_cover_load_concurrency';
const CAR_UI_SCALE_KEY = 'car_ui_scale';
export const CAR_UI_SCALES = [100, 110, 120] as const;
export const isCarUiScale = (value: unknown): value is number => CAR_UI_SCALES.some(step => step === value);
let initialization: Promise<void> | null = null;
let unsubscribeAudio: (() => void) | null = null;
let writes: Promise<unknown> = Promise.resolve();
let applyingNativeResume = false;
let persistedAutoResume = false;
let pendingWrites = 0;
let latestAutoResumeIntent = 0;

/** 存储损坏时保持默认两路，合法数字限制在触控设置允许的范围。 */
const normalizeCoverLoadConcurrency = (value: number): number => Number.isFinite(value) ? Math.max(1, Math.min(16, Math.round(value))) : 2;

/** 老 WebView 整页缩放会改变拖动坐标和固定栏占位。仅放大 rem，100% 时还原系统字号。 */
const applyUiScale = (percent: number) => {
    if (typeof document !== 'undefined') document.documentElement.style.fontSize = percent === 100 ? '' : `${percent}%`;
};

const storedUiScale = Number(getStoredString(CAR_UI_SCALE_KEY, '100'));

/** 只通过既有动作更新续播，避免产生第二份前端持久化语义。 */
const applyAutoResume = (enabled: boolean) => {
    if (useAudioSettingsStore.getState().autoPlayOnLaunch === enabled) return;
    applyingNativeResume = true;
    try {
        useAudioSettingsStore.getState().handleToggleAutoPlayOnLaunch(enabled);
    } finally {
        applyingNativeResume = false;
    }
};

export const useCarSettingsStore = create<CarSettingsState>((set, get) => ({
    uiScale: isCarUiScale(storedUiScale) ? storedUiScale : 100,
    setUiScale: percent => {
        if (!isAndroidCar() || !isCarUiScale(percent) || get().uiScale === percent) return;
        setStoredString(CAR_UI_SCALE_KEY, String(percent));
        applyUiScale(percent);
        set({ uiScale: percent });
        console.info('[CarSettings] 已调整界面缩放', { percent });
    },
    coverLoadConcurrency: normalizeCoverLoadConcurrency(Number(getStoredString(COVER_LOAD_CONCURRENCY_KEY, '2'))),
    setCoverLoadConcurrency: value => {
        const next = normalizeCoverLoadConcurrency(value);
        const previous = get().coverLoadConcurrency;
        if (previous === next) return;
        setStoredString(COVER_LOAD_CONCURRENCY_KEY, String(next));
        set({ coverLoadConcurrency: next });
        console.info('[CarSettings] 已调整封面加载并发', { previous, next });
    },
    preferences: null,
    cacheInfo: null,
    deviceInfo: null,
    errors: { preferences: false, cache: false, device: false },
    saving: false,
    refreshing: false,
    clearing: false,
    initialize: () => {
        if (!isAndroidCar()) return Promise.resolve();
        if (initialization && !get().errors.preferences) return initialization;
        applyUiScale(get().uiScale);
        unsubscribeAudio?.();
        unsubscribeAudio = null;
        initialization = (async () => {
            try {
                const preferences = await FoliaCar.getPreferences();
                persistedAutoResume = preferences.autoResume;
                applyAutoResume(preferences.autoResume);
                set(state => ({ preferences: { autoStart: preferences.autoStart, showOnStart: preferences.showOnStart }, errors: { ...state.errors, preferences: false } }));
                console.info('[CarSettings] 已恢复原生启动偏好', { autoStart: preferences.autoStart, autoResume: preferences.autoResume });
            } catch (error) {
                // 原生偏好不可读时不猜测已启用续播，允许用户从设置页重试。
                applyAutoResume(false);
                set(state => ({ errors: { ...state.errors, preferences: true } }));
                initialization = null;
                console.warn('[CarSettings] 读取启动偏好失败', error);
            }
            // 读取暂时失败也继续同步官方命令；保存失败会回退到最后确认的原生续播值。
            unsubscribeAudio = useAudioSettingsStore.subscribe((state, previous) => {
                if (!applyingNativeResume && state.autoPlayOnLaunch !== previous.autoPlayOnLaunch) {
                    void get().setPreferences({ autoResume: state.autoPlayOnLaunch });
                }
            });
        })();
        return initialization;
    },
    setPreferences: patch => {
        if (!isAndroidCar()) return Promise.resolve(false);
        const autoResumeIntent = patch.autoResume === undefined ? null : ++latestAutoResumeIntent;
        pendingWrites += 1;
        set({ saving: true });
        // 串行保存，避免连续点击时旧响应覆盖最后一次选择。
        const operation = writes.then(async () => {
            try {
                const preferences = await FoliaCar.setPreferences(patch);
                persistedAutoResume = preferences.autoResume;
                set(state => ({ preferences: { autoStart: preferences.autoStart, showOnStart: preferences.showOnStart }, errors: { ...state.errors, preferences: false } }));
                console.info('[CarSettings] 已保存启动偏好', patch);
                return true;
            } catch (error) {
                // 两次 true 也可能是不同意图；旧写入失败不能回退已经排队的新选择。
                if (autoResumeIntent !== null && autoResumeIntent === latestAutoResumeIntent) applyAutoResume(persistedAutoResume);
                set(state => ({ errors: { ...state.errors, preferences: true } }));
                console.warn('[CarSettings] 保存启动偏好失败', error);
                return false;
            } finally {
                pendingWrites -= 1;
                set({ saving: pendingWrites > 0 });
            }
        });
        writes = operation;
        return operation;
    },
    refreshInfo: async () => {
        if (!isAndroidCar() || get().refreshing) return;
        set({ refreshing: true });
        const [cache, device] = await Promise.allSettled([FoliaCar.getCacheInfo(), FoliaCar.getDeviceInfo()]);
        if (cache.status === 'rejected') console.warn('[CarSettings] 读取缓存信息失败', cache.reason);
        if (device.status === 'rejected') console.warn('[CarSettings] 读取设备诊断失败', device.reason);
        set(state => ({
            cacheInfo: cache.status === 'fulfilled' ? cache.value : null,
            deviceInfo: device.status === 'fulfilled' ? device.value : null,
            refreshing: false,
            errors: { ...state.errors, cache: cache.status === 'rejected', device: device.status === 'rejected' },
        }));
    },
    clearCache: async () => {
        if (!isAndroidCar() || get().clearing) return;
        set({ clearing: true });
        try {
            const cacheInfo = await FoliaCar.clearCache();
            set(state => ({ cacheInfo, errors: { ...state.errors, cache: false } }));
            console.info('[CarSettings] 已清理可释放缓存', { bytes: cacheInfo.bytes });
        } catch (error) {
            set(state => ({ errors: { ...state.errors, cache: true } }));
            console.warn('[CarSettings] 清理缓存失败', error);
        } finally {
            set({ clearing: false });
        }
    },
    dispose: () => {
        unsubscribeAudio?.();
        unsubscribeAudio = null;
        initialization = null;
    },
}));
