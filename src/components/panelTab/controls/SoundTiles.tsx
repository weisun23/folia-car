import React from 'react';
import { isAndroidCar } from '../../../android/nativeBridge';
import { SlidersHorizontal } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAudioSettingsStore } from '../../../stores/useAudioSettingsStore';
import { loopModeIcon, loopModeLabelName } from '../../shared/loopModeDisplay';
import { QuickTile } from './QuickTile';

// src/components/panelTab/controls/SoundTiles.tsx
// 音量下面的三块：循环（名字就是当前状态）、智能过渡、音频效果器（打开效果器窗口，处理开着时亮起）。
// 当前过渡已移除；Android 使用原生音频，仅保留有效的循环入口。

interface SoundTilesProps {
    loopMode: 'off' | 'all' | 'one';
    /** Receives the click so the handler can stop it from reaching the panel container. */
    onToggleLoop: (event?: React.MouseEvent) => void;
    loopToggleDisabled: boolean;
}

const SoundTiles: React.FC<SoundTilesProps> = ({ loopMode, onToggleLoop, loopToggleDisabled }) => {
    const { t } = useTranslation();
    const isEqualizerOn = useAudioSettingsStore(state => state.audioEqualizerSettings.enabled);
    const openAudioEqualizer = useAudioSettingsStore(state => state.openAudioEqualizer);
    const LoopIcon = loopModeIcon(loopMode);

    return (
        <div className={`mt-2 grid ${isAndroidCar() ? 'grid-cols-1' : 'grid-cols-2'} gap-2`}>
            <QuickTile
                kind="toggle"
                icon={<LoopIcon size={18} />}
                iconKey={loopMode}
                label={t(`player.${loopModeLabelName(loopMode)}`)}
                lit={loopMode !== 'off'}
                disabled={loopToggleDisabled}
                onClick={(event) => {
                    onToggleLoop(event);
                }}
            />
            {!isAndroidCar() && <QuickTile
                kind="open"
                icon={<SlidersHorizontal size={18} />}
                label={t('ui.equalizerTitle')}
                lit={isEqualizerOn}
                onClick={openAudioEqualizer}
            />}
        </div>
    );
};

export default SoundTiles;
