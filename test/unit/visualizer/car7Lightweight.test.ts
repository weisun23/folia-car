import { afterEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_VISUALIZER_BACKGROUND_MODES, BUILTIN_VISUALIZER_MODES } from '@/types/visualizerModes';
import { readStoredVisualizerMode, readStoredVisualizerBackgroundMode, resolveVisualizerBackgroundMode } from '@/stores/visualizerSettingsPersistence';
import { compressConfig, decompressConfig } from '@/utils/appearanceCodec';

// 车机只加载保留的歌词和静态背景；旧主题可继续读取，不能触发已经删除的效果。
describe('car.7 轻量视觉兼容', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('内建清单仅保留 Classic、Still 与 Common', () => {
        expect([...BUILTIN_VISUALIZER_MODES]).toEqual(['classic', 'still']);
        expect([...BUILTIN_VISUALIZER_BACKGROUND_MODES]).toEqual(['common']);
    });

    it.each(['cadenza', 'cadenze', 'diorama', 'tempera', 'lumiere'])('旧歌词模式 %s 启动回退 Classic', mode => {
        vi.stubGlobal('window', {});
        vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'visualizer_mode' ? mode : null });
        expect(readStoredVisualizerMode()).toBe('classic');
    });

    it.each(['latent', 'monet', 'nomand', 'url', 'sora'])('旧背景 %s 启动回退 Common', mode => {
        vi.stubGlobal('window', {});
        vi.stubGlobal('localStorage', { getItem: () => mode });
        expect(resolveVisualizerBackgroundMode(readStoredVisualizerBackgroundMode(), 'classic')).toBe('common');
    });

    it('旧主题导入回退效果，同时保留配色、封面开关与 Classic 参数', () => {
        const theme = { light: { name: '保留主题', backgroundColor: '#abcdef' }, dark: { name: '夜间', backgroundColor: '#123456' } };
        const config = decompressConfig(JSON.stringify({ theme, visualizerMode: 'tempera', visualizerBackgroundMode: 'latent', useCoverColorBg: true, classicTuning: { wordSpacing: 0.9 }, temperaTuning: { obsolete: true }, visualizerTunings: { classic: { wordSpacing: 0.9 }, tempera: { obsolete: true } } }));
        expect(config.theme).toEqual(theme);
        expect(config.visualizerMode).toBe('classic');
        expect(config.visualizerBackgroundMode).toBe('common');
        expect(config.useCoverColorBg).toBe(true);
        expect(config.classicTuning.wordSpacing).toBe(0.9);
        expect(config.visualizerTunings).toEqual({ classic: { wordSpacing: 0.9 } });
        expect(config).not.toHaveProperty('temperaTuning');
    });

    it('压缩主题导入保留 Still 和配色，不恢复已删除的 tuning', () => {
        const config = decompressConfig(compressConfig({ visualizerMode: 'still', visualizerBackgroundMode: 'common', useCoverColorBg: true, classicTuning: { wordSpacing: 0.85 }, visualizerTunings: { classic: { wordSpacing: 0.85 }, sonnet: { old: true } } }));
        expect(config.visualizerMode).toBe('still');
        expect(config.visualizerBackgroundMode).toBe('common');
        expect(config.visualizerTunings).toEqual({ classic: { wordSpacing: 0.85 } });
        expect(config.useCoverColorBg).toBe(true);
    });
});
