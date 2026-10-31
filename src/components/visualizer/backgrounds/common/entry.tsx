import React from 'react';
import { Cone } from 'lucide-react';
import { defineVisualizerBackground } from '../definition';
import { QuickControlToggle } from '../../../shared/QuickControlChip';
import CommonBackgroundSettingsCard from './CommonBackgroundSettingsCard';
import FluidBackground from './FluidBackground';

// 通用背景只保留静态主题配色与封面，不再创建几何动画或音频驱动图层。
export default defineVisualizerBackground({
    mode: 'common',
    order: 10,
    labelKey: 'options.visualizerBackgroundModeCommon',
    labelFallback: 'Common',
    glyph: <circle cx="12" cy="12" r="7" />,
    command: {
        title: 'Background: Common',
        description: 'Switch background to general layout',
        keywords: ['background general', 'common', 'general', '通用背景', 'ty', '背景切换到 通用', '背景切换到通用'],
    },
    song: ({ config, coverUrl }) => [config?.common?.useCoverColorBg ? coverUrl ?? null : null],
    render: ({ config, theme, coverUrl }) => {
        const useCoverColorBg = config?.common?.useCoverColorBg ?? false;
        return (
            <>
                {useCoverColorBg && <div className="absolute inset-0 z-0"><FluidBackground coverUrl={coverUrl} theme={theme} /></div>}
                <div className="absolute inset-0 z-0 transition-colors duration-1000" style={{ backgroundColor: theme.backgroundColor, opacity: useCoverColorBg ? config?.common?.opacity ?? 0.75 : 1 }} />
            </>
        );
    },
    renderSettingsPanel: props => <CommonBackgroundSettingsCard {...props} />,
    renderQuickControls: ({ config, actions, t }) => {
        const enabled = config?.common?.useCoverColorBg ?? false;
        return <QuickControlToggle active={enabled} label={t(enabled ? 'theme.addCoverColor' : 'theme.useDefaultColor')} onToggle={() => actions?.common?.onCoverColorChange?.(!enabled)}><Cone size={14} /></QuickControlToggle>;
    },
    resetSettings: actions => {
        actions?.common?.onOpacityChange?.(0.75);
        actions?.common?.onCoverColorChange?.(false);
    },
});
