import React from 'react';
import { QuickControlChip } from '../../shared/QuickControlChip';
import { defineVisualizer, type VisualizerQuickControlsProps } from '../definition';
import { nebbiaBackgroundConfig } from './nebbiaBehind';
import nebbiaTuning from './tuning';
import type { NebbiaTuning } from './types';
const NebbiaSettingsPanel = React.lazy(() => import('./NebbiaSettingsPanel'));
const NEBBIA_APPEAR_LABEL_KEYS = { write: 'options.nebbiaAppearWrite', fade: 'options.nebbiaAppearFade', breath: 'options.nebbiaAppearBreath' };
const NEBBIA_FADE_LABEL_KEYS = { fog: 'options.nebbiaFadeFog', fingers: 'options.nebbiaFadeFingers' };

const VisualizerNebbia = React.lazy(() => import('./VisualizerNebbia'));

// src/components/visualizer/nebbia/entry.tsx
// Registers 雾笺 (Nebbia): writing lyrics with a fingertip on the fogged-up window of a bus on a rainy night.
// Each character is written stroke by stroke in its stroke order and wipes the fog clear onto the city
// outside; beads gather along the wipe, drops run down, the fog creeps back. Raindrops hit the glass with
// the vocal, and two spotlights from the street follow the character being sung.

// 播放页的两个小按钮按这几组常用搭配轮换（设置里可以随意组合；不是其中哪一组时显示「自定义」）
const APPEAR_PRESETS: { appear: NebbiaTuning['appear']; labelKey: string }[] = [
    { appear: ['write', 'fade'], labelKey: 'options.nebbiaAppearAuto' },
    { appear: ['write'], labelKey: NEBBIA_APPEAR_LABEL_KEYS.write },
    { appear: ['fade'], labelKey: NEBBIA_APPEAR_LABEL_KEYS.fade },
    { appear: ['fade', 'breath'], labelKey: NEBBIA_APPEAR_LABEL_KEYS.breath },
];
const FADE_PRESETS: { fade: NebbiaTuning['fade']; labelKey: string }[] = [
    { fade: ['fog'], labelKey: NEBBIA_FADE_LABEL_KEYS.fog },
    { fade: ['fingers'], labelKey: NEBBIA_FADE_LABEL_KEYS.fingers },
    { fade: ['fog', 'fingers'], labelKey: 'options.nebbiaFadeMix' },
];
/** 当前搭配在预设里的位置；不在里面是 -1。 */
const presetIndex = (presets: { labelKey: string }[], pick: (i: number) => readonly string[], on: readonly string[]) => (
    presets.findIndex((_, i) => pick(i).join() === on.join())
);

export default defineVisualizer({
    mode: 'nebbia',
    performanceTier: 'heavy', // 雨窗折射、多缓冲雾效及场景合成。
    order: 29,
    labelKey: 'ui.visualizerNebbia',
    labelFallback: '雾笺',
    previewSeed: 'nebbia',
    previewStartOffset: 0,
    // 雾笺：一扇窗，雾上手指写的一笔，几颗水珠
    glyph: (
        <>
            <rect x="3.5" y="4.5" width="17" height="15" rx="1.5" />
            <path d="M7 14c2-3.5 4-3.5 5 0s3 3 5-1" opacity="0.6" />
            <path d="M8 8v1.5M15.5 7.5v2" opacity="0.5" />
        </>
    ),
    command: {
        title: 'Visualizer: Nebbia',
        description: 'Switch to the Nebbia fogged-window writing',
        keywords: ['nebbia', 'rain window', 'fog', 'bus window', 'writing on glass', 'raindrops', '雾笺', '起雾', '玻璃写字', '公交车', '雨夜'],
    },
    // 画面自己画窗外的夜景时不要共用背景；窗外选了共用背景、或播放页透明时照常画它（nebbiaBehind.ts）。
    background: nebbiaBackgroundConfig,
    usesWordSegmentation: true,
    // 车机只使用普通歌词时钟与固定动画，不启动智能分析或后台预热。
    // Deliberately unkeyed on the seed: the runtime takes a track change in place (createNebbiaRuntime.ts).
    render: props => <VisualizerNebbia {...props} nebbiaTuning={nebbiaTuning.read(props.visualizerTunings)} />,
    renderSettingsPanel: props => <NebbiaSettingsPanel {...props} />,
    renderQuickControls: ({ tuning, onTuningChange, t }: VisualizerQuickControlsProps<NebbiaTuning>) => {
        const ai = presetIndex(APPEAR_PRESETS, i => APPEAR_PRESETS[i].appear, tuning.appear);
        const fi = presetIndex(FADE_PRESETS, i => FADE_PRESETS[i].fade, tuning.fade);
        const appear = t(ai >= 0 ? APPEAR_PRESETS[ai].labelKey : 'options.nebbiaCustom');
        const fade = t(fi >= 0 ? FADE_PRESETS[fi].labelKey : 'options.nebbiaCustom');
        return (
            <>
                <QuickControlChip
                    label={appear}
                    title={`${t('options.nebbiaAppear')}: ${appear}`}
                    onClick={() => onTuningChange({ appear: APPEAR_PRESETS[(ai + 1) % APPEAR_PRESETS.length].appear })}
                />
                <QuickControlChip
                    label={fade}
                    title={`${t('options.nebbiaFade')}: ${fade}`}
                    onClick={() => onTuningChange({ fade: FADE_PRESETS[(fi + 1) % FADE_PRESETS.length].fade })}
                />
            </>
        );
    },
});
