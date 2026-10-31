import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_CLASSIC_TUNING, type VisualizerMode } from '../../../src/types';
import type { VisualizerSharedProps } from '../../../src/components/visualizer/definition';
import classicTuning from '../../../src/components/visualizer/classic/tuning';
import {
    applyVisualizerTuning,
    applyVisualizerTuningsToSettings,
    collectVisualizerTunings,
    getVisualizerTuningModes,
} from '../../../src/components/visualizer/tuningRegistry';
import { useVisualizerTunings } from '../../../src/components/visualizer/useVisualizerTunings';
import { useVisualizerSettingsStore } from '../../../src/stores/useVisualizerSettingsStore';

// Verifies that mode-local tuning adapters are auto-discovered for transport and settings bridges.
describe('visualizer tuning registry', () => {
    // The folders are the list: a style with a tuning.ts is found under its folder's name.
    it('auto-discovers every mode with dedicated tuning', () => {
        const visualizerDir = path.resolve(__dirname, '../../../src/components/visualizer');
        const foldersWithTuning = readdirSync(visualizerDir)
            .filter(name => existsSync(path.join(visualizerDir, name, 'tuning.ts')));

        expect(foldersWithTuning.length).toBeGreaterThan(0);
        expect(getVisualizerTuningModes().sort()).toEqual(foldersWithTuning.sort());
    });

    it('reads a style its own tuning: the stored object itself, or its defaults when there is none', () => {
        const stored = { ...DEFAULT_CLASSIC_TUNING };

        expect(classicTuning.read({ classic: stored })).toBe(stored);
        expect(classicTuning.read({})).toBe(DEFAULT_CLASSIC_TUNING);
        expect(classicTuning.read()).toBe(DEFAULT_CLASSIC_TUNING);
    });

    // The mod export window hands the bundle over only as the third argument; a style without `apply`
    // reads it from the props.
    it('puts the bundle on the props for a style with apply and for one without', () => {
        const stored = { ...DEFAULT_CLASSIC_TUNING };
        const bundle = { classic: stored };
        const bare = {} as VisualizerSharedProps;

        const withApply = applyVisualizerTuning('classic', bare, bundle);
        const withoutApply = applyVisualizerTuning('no-such-style' as VisualizerMode, bare, bundle);

        expect(withApply.visualizerTunings).toBe(bundle);
        expect(withoutApply.visualizerTunings).toBe(bundle);
        expect(classicTuning.read(withoutApply.visualizerTunings)).toBe(stored);
        expect(applyVisualizerTuning('classic', bare)).toBe(bare);
    });

    it('collects and applies Classic tuning through its discovered adapter', () => {
        const handleSetClassicTuning = vi.fn();
        const settings = {
            classicTuning: DEFAULT_CLASSIC_TUNING,
            handleSetClassicTuning,
        };

        expect(collectVisualizerTunings(settings).classic).toEqual(DEFAULT_CLASSIC_TUNING);
        applyVisualizerTuningsToSettings(settings, { classic: DEFAULT_CLASSIC_TUNING });
        expect(handleSetClassicTuning).toHaveBeenCalledWith(DEFAULT_CLASSIC_TUNING);
    });

    // The renderer, the OBS source and the mod export all take the bundle from this hook.
    it('hands the hook every style that has a tuning file, as the store holds it', () => {
        let tunings: Partial<ReturnType<typeof useVisualizerTunings>> = {};
        renderToString(createElement(() => {
            tunings = useVisualizerTunings();
            return null;
        }));

        const state = useVisualizerSettingsStore.getState();

        expect(Object.keys(tunings).sort()).toEqual(getVisualizerTuningModes().sort());
        expect(tunings.classic).toBe(state.classicTuning);
    });
});
