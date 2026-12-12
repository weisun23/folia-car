import { Car, ClipboardCopy, HardDrive, Power } from 'lucide-react';
import { isAndroidCar } from '../../../android/nativeBridge';
import { useCarSettingsStore } from '../../../stores/useCarSettingsStore';
import { copyText } from '../../../utils/system/clipboard';
import { createSettingsAnchorCommand, defineCommand } from '../commandFactories';
import type { CommandPaletteCommand } from '../types';

// 车机功能命令复用设置动作；续播使用已有 settings-toggle-auto-play-on-launch 命令。
const ANDROID = { platform: ['web'] as ['web'], isAvailable: isAndroidCar };

export const carCommands: CommandPaletteCommand[] = [
    createSettingsAnchorCommand('car-settings', 'Car settings', 'Open Android startup, cache and diagnostics settings', ['android preferences', 'vehicle', '车机', '安卓设置'], 'carSettings', ANDROID),
    createSettingsAnchorCommand('car-cover-loading', 'Cover loading concurrency', 'Choose how many gallery covers load simultaneously', ['cover loading', 'image concurrency', '封面并发', '封面加载数量'], 'carCoverLoadConcurrency', ANDROID),
    createSettingsAnchorCommand('car-performance', 'Device performance check', 'Measure lyric rendering and choose a preset',
        ['lyric benchmark', 'frame rate', '车机性能', '帧率检测'], 'carPerformance', ANDROID),
    defineCommand({
        id: 'car-auto-start-toggle',
        group: 'settings',
        title: 'Start after boot',
        description: 'Toggle Android startup when the system permits',
        keywords: ['boot receiver', 'startup policy', '开机', '自启'],
        icon: Power,
        ...ANDROID,
        execute: async () => {
            await useCarSettingsStore.getState().initialize();
            const { preferences, setPreferences } = useCarSettingsStore.getState();
            return preferences ? setPreferences({ autoStart: !preferences.autoStart }) : false;
        },
    }),
    defineCommand({
        id: 'car-show-on-start-toggle',
        group: 'settings',
        title: 'Show after startup',
        description: 'Toggle showing the app after an automatic start',
        keywords: ['launch screen', 'foreground launch', '启动界面', '显示界面'],
        icon: Car,
        ...ANDROID,
        execute: async () => {
            await useCarSettingsStore.getState().initialize();
            const { preferences, setPreferences } = useCarSettingsStore.getState();
            return preferences ? setPreferences({ showOnStart: !preferences.showOnStart }) : false;
        },
    }),
    // 清理需看过占用并确认，因此命令只导航到同一设置页。
    { ...createSettingsAnchorCommand('car-cache', 'Car audio cache', 'View cache use and confirm clearing unused audio', ['native cache', 'disk usage', '车机缓存', '清理缓存'], 'carCache', ANDROID), icon: HardDrive },
    defineCommand({
        id: 'car-diagnostics-copy',
        group: 'settings',
        title: 'Copy car diagnostics',
        description: 'Copy Android and WebView device information without sending it',
        keywords: ['device report', 'webview version', '系统诊断', '复制设备信息'],
        icon: ClipboardCopy,
        ...ANDROID,
        execute: async () => {
            await useCarSettingsStore.getState().refreshInfo();
            const { deviceInfo } = useCarSettingsStore.getState();
            if (!deviceInfo) return false;
            try {
                await copyText(JSON.stringify(deviceInfo, null, 2));
                return true;
            } catch (error) {
                console.warn('[CarSettings] 复制设备诊断失败', error);
                return false;
            }
        },
    }),
];
