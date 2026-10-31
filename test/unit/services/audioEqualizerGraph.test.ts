import { describe, expect, it, vi } from 'vitest';
import {
    applyAudioEqualizerSettings,
    connectAudioEqualizerGraph,
} from '@/services/audioEqualizerGraph';
import { AUDIO_EQUALIZER_BANDS, audioEqualizerBandShape, type AudioEqualizerSettings } from '@/utils/audioEqualizer';
import { createNeutralAudioEffects } from '@/utils/audioEffects';

// test/unit/services/audioEqualizerGraph.test.ts
// 均衡器滤波类型、增益目标和平滑时长的普通音频回归。

const settings = (gains: number[]): AudioEqualizerSettings => ({
    enabled: true,
    gains,
    preset: 'custom1',
    effects: createNeutralAudioEffects(),
    customSlots: [],
});

const createFilter = () => ({
    type: 'peaking',
    frequency: { value: 0 },
    Q: { value: 0 },
    gain: { value: 0, cancelScheduledValues: vi.fn(), setTargetAtTime: vi.fn() },
    connect: vi.fn(),
});

describe('applyAudioEqualizerSettings', () => {
    it('hands the time constant to every band', () => {
        const nodes = AUDIO_EQUALIZER_BANDS.map(() => createFilter()) as unknown as BiquadFilterNode[];
        const gains = AUDIO_EQUALIZER_BANDS.map((_, index) => index - 4);
        applyAudioEqualizerSettings({ currentTime: 3 } as AudioContext, nodes, settings(gains), 0.2);
        nodes.forEach((node, index) => {
            expect(node.gain.cancelScheduledValues).toHaveBeenCalledWith(3);
            expect(node.gain.setTargetAtTime).toHaveBeenCalledWith(gains[index], 3, 0.2);
        });
    });

    it('keeps the short time constant when none is given', () => {
        const nodes = AUDIO_EQUALIZER_BANDS.map(() => createFilter()) as unknown as BiquadFilterNode[];
        applyAudioEqualizerSettings({ currentTime: 1 } as AudioContext, nodes, settings(Array(10).fill(2)));
        nodes.forEach((node) => {
            expect(node.gain.setTargetAtTime).toHaveBeenCalledWith(2, 1, 0.015);
        });
    });
});

describe('connectAudioEqualizerGraph', () => {
    it('shapes the filters as audioEqualizerBandShape says', () => {
        const filters = AUDIO_EQUALIZER_BANDS.map(() => createFilter());
        const context = { sampleRate: 48_000, createBiquadFilter: vi.fn(() => filters.shift()) } as unknown as AudioContext;
        const nodesRef = { current: [] as BiquadFilterNode[] };
        connectAudioEqualizerGraph({
            context,
            input: { connect: vi.fn() } as unknown as AudioNode,
            output: {} as AudioNode,
            nodesRef,
            settings: settings(Array(10).fill(0)),
        });
        expect(nodesRef.current.map((node) => node.type)).toEqual(AUDIO_EQUALIZER_BANDS.map((_, index) => audioEqualizerBandShape(index)));
    });
});
