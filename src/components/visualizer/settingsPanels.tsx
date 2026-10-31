import React from 'react';
import { DEFAULT_CLASSIC_TUNING, type ClassicTuning } from '../../types';
import { Group, Reveal, Row, Segmented, Toggle, type SettingsGroupDef } from '../modal/settings/kit';
import { type VisualizerSettingsPanelProps } from './definition';
import { SliderRow, times } from './panelRows';

// Classic 保留的歌词设置，其他已移除样式不再注册参数面板。
const CLASSIC_GROUP: SettingsGroupDef = { id: 'vis-classic', titleKey: 'options.classicSettings' };
const clampClassicBreathingFloatMultiplier = (value: number) => Math.min(2, Math.max(0, value));
const clampClassicWordSpacing = (value: number) => Math.min(2, Math.max(0, value));

export const ClassicSettingsPanel: React.FC<VisualizerSettingsPanelProps<ClassicTuning>> = ({
    t,
    onSliderPointerDown,
    onSliderCommit,
    tuning: classicTuning = DEFAULT_CLASSIC_TUNING,
    onTuningChange: onClassicTuningChange,
}) => {
    const resolvedClassicTuning: Required<ClassicTuning> = {
        enableWordRotation: classicTuning.enableWordRotation ?? DEFAULT_CLASSIC_TUNING.enableWordRotation,
        breathingFloatMultiplier: clampClassicBreathingFloatMultiplier(
            classicTuning.breathingFloatMultiplier ?? DEFAULT_CLASSIC_TUNING.breathingFloatMultiplier,
        ),
        useLegacyLayout: classicTuning.useLegacyLayout ?? DEFAULT_CLASSIC_TUNING.useLegacyLayout ?? false,
        wordSpacing: clampClassicWordSpacing(
            classicTuning.wordSpacing ?? DEFAULT_CLASSIC_TUNING.wordSpacing ?? 0.7
        ),
    };
    const drag = { onDragStart: onSliderPointerDown, onDragEnd: onSliderCommit };

    return (
        <Group def={CLASSIC_GROUP}>
            <Row label={t('options.classicWordRotation')}>
                <Toggle
                    checked={resolvedClassicTuning.enableWordRotation}
                    onChange={(enabled) => onClassicTuningChange?.({ enableWordRotation: enabled })}
                />
            </Row>
            <Row label={t('options.classicLegacyLayout')}>
                <Segmented
                    value={resolvedClassicTuning.useLegacyLayout ? 'legacy' : 'adaptive'}
                    options={[
                        { value: 'adaptive', label: t('options.classicLegacyLayoutOff') },
                        { value: 'legacy', label: t('options.classicLegacyLayoutOn') },
                    ]}
                    onChange={(next) => onClassicTuningChange?.({ useLegacyLayout: next === 'legacy' })}
                />
            </Row>
            <SliderRow
                {...drag}
                label={t('options.classicBreathingFloatMultiplier')}
                value={resolvedClassicTuning.breathingFloatMultiplier}
                min={0}
                max={2}
                step={0.05}
                format={times}
                onChange={(value) => onClassicTuningChange?.({ breathingFloatMultiplier: value })}
            />
            <Reveal when={!resolvedClassicTuning.useLegacyLayout}>
                <SliderRow
                    {...drag}
                    label={t('options.classicWordSpacing')}
                    value={resolvedClassicTuning.wordSpacing}
                    min={0}
                    max={2}
                    step={0.05}
                    format={times}
                    onChange={(value) => onClassicTuningChange?.({ wordSpacing: value })}
                />
            </Reveal>
        </Group>
    );
};
