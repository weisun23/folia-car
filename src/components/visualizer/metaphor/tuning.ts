import { normalizeLyricRenderOverride } from '../nebbia/types';
import { defineVisualizerTuning, numberWithin, type StoredTuningFields } from '../tuningDefinition';
import { DEFAULT_METAPHOR_TUNING, METAPHOR_BOOLEAN_KEYS, METAPHOR_LIMITS, type MetaphorBooleanKey, type MetaphorNumberKey, type MetaphorTuning } from './types';

// src/components/visualizer/metaphor/tuning.ts
// 隐喻的 tuning：默认值、在设置 store 里的字段、存在哪。渲染器经 read() 从 tuning 包里取（entry.tsx），没有具名 prop。

declare module '../tuningDefinition' {
    interface VisualizerTuningSettings extends StoredTuningFields<'metaphorTuning', 'handleSetMetaphorTuning', 'handleResetMetaphorTuning', MetaphorTuning> {}
}

/** 存着的值、导入或同步来的值，读成一份完整合法的 tuning：缺的、类型不对的用默认，数值夹进范围。 */
export const normalizeMetaphorTuning = (stored: unknown): MetaphorTuning => {
    const values = (stored && typeof stored === 'object' ? stored : {}) as Partial<Record<keyof MetaphorTuning, unknown>>;
    const base = DEFAULT_METAPHOR_TUNING;
    const numbers = Object.fromEntries((Object.keys(METAPHOR_LIMITS) as MetaphorNumberKey[]).map(key => [
        key,
        numberWithin(values[key], base[key], METAPHOR_LIMITS[key].min, METAPHOR_LIMITS[key].max),
    ])) as Pick<MetaphorTuning, MetaphorNumberKey>;
    const switches = Object.fromEntries(METAPHOR_BOOLEAN_KEYS.map(key => [
        key,
        typeof values[key] === 'boolean' ? values[key] : base[key],
    ])) as Pick<MetaphorTuning, MetaphorBooleanKey>;
    // 雾笺校验器把非法档位也归为 global。只有显式导入的 global 才用原生倍率，缺省或损坏时用车机默认档。
    const override = values.render as Partial<MetaphorTuning['render']> | undefined;
    const render = normalizeLyricRenderOverride(override);
    if (render.scale === 'global' && override?.scale !== 'global') render.scale = base.render.scale;
    return { render, ...numbers, ...switches };
};

export default defineVisualizerTuning<MetaphorTuning>({
    mode: 'metaphor',
    defaults: DEFAULT_METAPHOR_TUNING,
    settingsKey: 'metaphorTuning',
    settingsSetterKey: 'handleSetMetaphorTuning',
    settingsResetterKey: 'handleResetMetaphorTuning',
    storage: {
        key: 'metaphor_tuning',
        read: normalizeMetaphorTuning,
        // 先合并再归一化，设置面板、导入和同步走同一套校验。
        merge: (held, patch) => normalizeMetaphorTuning({ ...held, ...patch }),
        resetNotice: 'notifications.metaphorReset',
    },
});
