import { createBalanceMeter, type BalanceMeter } from './volumeBalance/balanceMeter';

// 普通单曲播放的音源与每曲响度补偿；均衡器和输出音量由 playbackGraph 连接。
export interface PlaybackDeckChain {
    source: MediaElementAudioSourceNode;
    replayGain: GainNode;
    balanceMeter: BalanceMeter;
}

/** 将单个播放器连接到共用输出，保留 ReplayGain 与实时智能音量平衡。 */
export const connectPlaybackDeck = (context: AudioContext, element: HTMLAudioElement, output: AudioNode): PlaybackDeckChain => {
    const source = context.createMediaElementSource(element);
    const replayGain = context.createGain();
    source.connect(replayGain).connect(output);
    return { source, replayGain, balanceMeter: createBalanceMeter(context, source, output, element) };
};

/** 取消旧增益调度后平滑调整音量，避免定位或切换 ReplayGain 时爆音。 */
export const rampGain = (context: AudioContext, gain: GainNode, value: number, seconds = 0) => {
    const now = context.currentTime;
    if (typeof gain.gain.cancelAndHoldAtTime === 'function') gain.gain.cancelAndHoldAtTime(now);
    else gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(seconds > 0 ? gain.gain.value : value, now);
    if (seconds > 0) gain.gain.linearRampToValueAtTime(value, now + seconds);
};
