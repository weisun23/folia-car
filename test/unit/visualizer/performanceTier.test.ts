import { describe, expect, it } from 'vitest';
import { BUILTIN_VISUALIZER_MODES } from '../../../src/types/visualizerModes';
import { VISUALIZER_REGISTRY, getVisualizerRegistryEntry } from '../../../src/components/visualizer/registry';

// 分类覆盖全部内建样式；GPU能力与默认效果开销分别判断，不将WebGL一律归为高开销。
describe('歌词默认效果开销分类', () => {
    it('全部内建样式均声明且只声明一个有效档位', () => {
        expect(VISUALIZER_REGISTRY.map(entry => entry.mode).sort()).toEqual([...BUILTIN_VISUALIZER_MODES].sort());
        expect(VISUALIZER_REGISTRY.every(entry => ['light', 'balanced', 'heavy'].includes(entry.performanceTier))).toBe(true);
    });
    it('低配优先项及不同渲染引擎的边界保持明确', () => {
        for (const mode of ['still', 'classic', 'partita']) expect(getVisualizerRegistryEntry(mode).performanceTier).toBe('light');
        expect(getVisualizerRegistryEntry('diorama').performanceTier).toBe('balanced');
        expect(getVisualizerRegistryEntry('claddagh').performanceTier).toBe('heavy');
        expect(getVisualizerRegistryEntry('machi').performanceTier).toBe('heavy');
        expect(getVisualizerRegistryEntry('metaphor').performanceTier).toBe('heavy');
    });
});
