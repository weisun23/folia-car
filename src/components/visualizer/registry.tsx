import { type VisualizerMode } from '../../types';
import { BUILTIN_VISUALIZER_MODES, DEFAULT_VISUALIZER_MODE, assertBuiltinModeList } from '../../types/visualizerModes';
import {
    type VisualizerEntryModule,
    type VisualizerRegistryEntry,
} from './definition';

export type {
    VisualizerRegistryEntry,
    VisualizerSettingsPanelProps,
    VisualizerSharedProps,
} from './definition';

// Central mode registry. Entries are discovered from each visualizer's local entry file.
const visualizerEntryModules = import.meta.glob<VisualizerEntryModule>('./*/entry.tsx', { eager: true });

const buildVisualizerRegistry = (modules: Record<string, VisualizerEntryModule>) => {
    const entries = Object.entries(modules).map(([path, module]) => {
        if (!module.default) {
            throw new Error(`[VisualizerRegistry] Missing default export in ${path}`);
        }

        return module.default;
    });
    const byMode: Partial<Record<VisualizerMode, VisualizerRegistryEntry>> = {};

    entries.forEach(entry => {
        if (byMode[entry.mode]) {
            throw new Error(`[VisualizerRegistry] Duplicate visualizer mode "${entry.mode}"`);
        }

        byMode[entry.mode] = entry;
    });

    return {
        entries: [...entries].sort((left, right) => left.order - right.order),
        byMode,
    };
};

const { entries: VISUALIZER_REGISTRY, byMode: VISUALIZER_REGISTRY_BY_MODE } =
    buildVisualizerRegistry(visualizerEntryModules);

export { VISUALIZER_REGISTRY };

// 只有走 glob 的这一侧知道目录里真正有什么，所以自检放在这里：清单漏了或多了一个模式，
// 应用启动时就炸，而不是等到某个 store 悄悄把用户的模式重置成 classic。
assertBuiltinModeList('VisualizerRegistry', VISUALIZER_REGISTRY.map(entry => entry.mode), BUILTIN_VISUALIZER_MODES);

// 权威定义在 types/visualizerModes.ts —— 那里不含 UI，store 和 OBS 短码可以直接用。
// 这里再导出一次，是为了不打断已经从 registry 取它的 16 个模块。
export { DEFAULT_VISUALIZER_MODE };

export const hasVisualizerMode = (mode: string | null | undefined): mode is VisualizerMode =>
    Boolean(mode && VISUALIZER_REGISTRY_BY_MODE[mode as VisualizerMode]);

export const getVisualizerRegistryEntry = (mode: VisualizerMode) =>
    VISUALIZER_REGISTRY_BY_MODE[mode] ?? VISUALIZER_REGISTRY_BY_MODE[DEFAULT_VISUALIZER_MODE]!;

export const getVisualizerModeLabel = (mode: VisualizerMode, t: (key: string) => string) => {
    const entry = getVisualizerRegistryEntry(mode);
    const translated = t(entry.labelKey);
    return !translated || translated === entry.labelKey ? entry.labelFallback : translated;
};

export const getVisualizerPreviewStartOffset = (mode: VisualizerMode, loopDuration: number) => {
    if (loopDuration <= 0) {
        return 0;
    }

    return getVisualizerRegistryEntry(mode).previewStartOffset % loopDuration;
};

export const getVisualizerScopedSeed = (mode: VisualizerMode, scope: string) =>
    `${scope}-${getVisualizerRegistryEntry(mode).previewSeed}`;
