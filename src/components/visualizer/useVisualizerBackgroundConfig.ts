import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { VisualizerBackgroundConfig } from './backgrounds/definition';
import { useVisualizerSettingsStore } from '../../stores/useVisualizerSettingsStore';
import { useThemeSettingsStore } from '../../stores/useThemeSettingsStore';

// 通用背景继续复用主题的封面取色偏好和已保存的透明度。
export const useVisualizerBackgroundConfig = (): VisualizerBackgroundConfig => {
    const settings = useVisualizerSettingsStore(useShallow(state => ({ mode: state.visualizerBackgroundMode, opacity: state.backgroundOpacity })));
    const useCoverColorBg = useThemeSettingsStore(state => state.useCoverColorBg);
    return useMemo(() => ({ mode: settings.mode, common: { useCoverColorBg, opacity: settings.opacity } }), [settings, useCoverColorBg]);
};
