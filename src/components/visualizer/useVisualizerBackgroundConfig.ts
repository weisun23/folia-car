import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { VisualizerBackgroundConfig } from './backgrounds/definition';
import { useVisualizerSettingsStore } from '../../stores/useVisualizerSettingsStore';
import { useThemeSettingsStore } from '../../stores/useThemeSettingsStore';
import { useVisualizerAssetStore } from '../../stores/useVisualizerAssetStore';
import { backgroundTuningConfig, getBackgroundTunings } from './tuningRegistry';

// 背景复用已发布的存储字段和参数注册表，仅订阅当前配置需要的数据。
export const useVisualizerBackgroundConfig = (): VisualizerBackgroundConfig => {
    const settings = useVisualizerSettingsStore(useShallow(state => ({
        mode: state.visualizerBackgroundMode, opacity: state.backgroundOpacity,
        disableVignette: state.disableVisualizerVignette, disableGeometricBackground: state.disableVisualizerGeometricBackground,
        urlBackgroundList: state.urlBackgroundList, urlBackgroundSelectedId: state.urlBackgroundSelectedId,
        ...Object.fromEntries(getBackgroundTunings().map(tuning => [tuning.settingsKey, (state as unknown as Record<string, unknown>)[tuning.settingsKey]])),
    })));
    const useCoverColorBg = useThemeSettingsStore(state => state.useCoverColorBg);
    const customImage = useVisualizerAssetStore(state => state.monetBackgroundImage);
    return useMemo(() => ({
        ...backgroundTuningConfig(settings), mode: settings.mode, customImage,
        common: { useCoverColorBg, opacity: settings.opacity, disableVignette: settings.disableVignette, disableGeometricBackground: settings.disableGeometricBackground },
        url: { items: settings.urlBackgroundList, selectedId: settings.urlBackgroundSelectedId },
    }), [settings, useCoverColorBg, customImage]);
};
