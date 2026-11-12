import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { BUILTIN_VISUALIZER_MODES } from '../../../types/visualizerModes';
import type { VisualizerMode } from '../../../types';
import { useVisualizerSettingsStore } from '../../../stores/useVisualizerSettingsStore';
import { setStatusMessage } from '../../../stores/useStatusMessageStore';
import { pickRandomVisualizerMode } from '../../../utils/randomVisualizerModes';
import { getVisualizerModeLabel, getVisualizerRegistryEntry, VISUALIZER_REGISTRY } from '../registry';
import { VISUALIZER_PERFORMANCE_TIERS } from '../definition';

// src/components/visualizer/random/useRandomPool.ts
// The random pool as its two pickers show it (the lyric style window's page and the player panel's
// layer): the built-in styles in the shelf's order, which of them are on, and what a press does.
// Also the panel's other chip: drawing another style from the pool for the song that is playing.

const BUILTIN_MODES = new Set<string>(BUILTIN_VISUALIZER_MODES);

export const useRandomPool = () => {
    const { t } = useTranslation();
    const { modes, mode, setModes, setMode } = useVisualizerSettingsStore(useShallow(state => ({
        modes: state.randomVisualizerModes,
        mode: state.visualizerMode,
        setModes: state.handleSetRandomVisualizerModes,
        setMode: state.handleSetVisualizerMode,
    })));
    const options = useMemo(() => (
        VISUALIZER_REGISTRY
            .filter(entry => BUILTIN_MODES.has(entry.mode))
            .map(entry => ({ value: entry.mode, label: getVisualizerModeLabel(entry.mode, t) }))
    ), [t]);
    const allOn = modes.length === BUILTIN_VISUALIZER_MODES.length;
    const groups = VISUALIZER_PERFORMANCE_TIERS.map(tier => {
        const entries = VISUALIZER_REGISTRY.filter(entry => entry.performanceTier === tier && BUILTIN_MODES.has(entry.mode));
        const ids = new Set(entries.map(entry => entry.mode));
        const outside = modes.filter(mode => !ids.has(mode));
        return {
            tier,
            options: options.filter(option => ids.has(option.value)),
            modes: modes.filter(mode => ids.has(mode)),
            least: outside.length > 0 ? 0 : 1,
            // 每组控件只返回本组候选，合并时必须保留其他组，并继续使用原store归一化与持久化。
            setModes: (next: readonly VisualizerMode[]) => {
                if (outside.length + next.length === 0) {
                    setStatusMessage({ type: 'info', text: t('options.randomVisualizerAtLeastOne') });
                    return;
                }
                setModes([...outside, ...next]);
            },
        };
    });

    return {
        options,
        modes: modes as readonly VisualizerMode[],
        groups,
        setModes: (next: readonly VisualizerMode[]) => setModes(next),
        allOn,
        /**
         * Every built-in style. The 全选 button turns disabled under the press, and focus on a disabled
         * button drops to the page, which closes the panel's layer (Popover): the focus goes to the
         * grid's tab stop first, when the grid is given.
         */
        selectAll: (grid?: HTMLElement | null) => {
            grid?.querySelector<HTMLElement>('[data-value][tabindex="0"]')?.focus();
            setModes(BUILTIN_VISUALIZER_MODES);
        },
        /** 「已选 5/14」 */
        countLabel: t('options.randomPoolCount', { selected: modes.length, total: BUILTIN_VISUALIZER_MODES.length }),
        /** The style this song drew. */
        currentLabel: getVisualizerModeLabel(mode, t),
        currentPerformanceLabel: t(`options.visualizerCost_${getVisualizerRegistryEntry(mode).performanceTier}`),
        /** Said when the last style that is on is pressed: the pool keeps one at least. */
        refuse: () => setStatusMessage({ type: 'info', text: t('options.randomVisualizerAtLeastOne') }),
        /** The pool holds a style other than this song's. */
        canReroll: modes.some(entry => entry !== mode),
        /** Another style from the pool for this song, never the one it has; random stays on. */
        reroll: () => {
            const next = pickRandomVisualizerMode(modes, mode);
            if (next !== mode) setMode(next, { notify: false, preserveRandom: true });
        },
    };
};
