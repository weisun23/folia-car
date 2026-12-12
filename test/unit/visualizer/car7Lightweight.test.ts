import { afterEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_VISUALIZER_BACKGROUND_MODES, BUILTIN_VISUALIZER_MODES } from '@/types/visualizerModes';
import { readStoredVisualizerMode, readStoredVisualizerBackgroundMode, resolveVisualizerBackgroundMode } from '@/stores/visualizerSettingsPersistence';
import { compressConfig, decompressConfig } from '@/utils/appearanceCodec';

// 恢复官方效果后继续读取车机旧配置，缺失与未知模式仍回到轻量默认。
describe('车机官方效果恢复兼容', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('恢复全部官方模式，Classic、Still 与 Common 继续可用', () => {
        expect(BUILTIN_VISUALIZER_MODES).toHaveLength(18);
        expect(BUILTIN_VISUALIZER_MODES).toEqual(expect.arrayContaining(['classic', 'still', 'machi', 'nebbia', 'metaphor']));
        expect(BUILTIN_VISUALIZER_BACKGROUND_MODES).toHaveLength(7);
        expect(BUILTIN_VISUALIZER_BACKGROUND_MODES).toContain('common');
    });

    it.each(['cadenza', 'cadenze', 'diorama', 'tempera', 'lumiere', 'machi', 'nebbia', 'metaphor'])('历史歌词模式 %s 恢复原选择', mode => {
        vi.stubGlobal('window', {});
        vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'visualizer_mode' ? mode : null });
        expect(readStoredVisualizerMode()).toBe(mode === 'cadenze' ? 'cadenza' : mode);
    });

    it.each(['latent', 'monet', 'nomand', 'url', 'sora'])('历史背景 %s 恢复原选择', mode => {
        vi.stubGlobal('window', {});
        vi.stubGlobal('localStorage', { getItem: () => mode });
        expect(resolveVisualizerBackgroundMode(readStoredVisualizerBackgroundMode(), 'classic')).toBe(mode);
    });

    it('历史主题导入保留官方效果、配色、封面开关与参数', () => {
        const theme = { light: { name: '保留主题', backgroundColor: '#abcdef' }, dark: { name: '夜间', backgroundColor: '#123456' } };
        const config = decompressConfig(JSON.stringify({ theme, visualizerMode: 'tempera', visualizerBackgroundMode: 'latent', useCoverColorBg: true, classicTuning: { wordSpacing: 0.9 }, temperaTuning: { obsolete: true }, visualizerTunings: { classic: { wordSpacing: 0.9 }, tempera: { obsolete: true } } }));
        expect(config.theme).toEqual(theme);
        expect(config.visualizerMode).toBe('tempera');
        expect(config.visualizerBackgroundMode).toBe('latent');
        expect(config.useCoverColorBg).toBe(true);
        expect(config.classicTuning.wordSpacing).toBe(0.9);
        expect(config.visualizerTunings).toEqual({ classic: { wordSpacing: 0.9 }, tempera: { obsolete: true } });
        expect(config.temperaTuning).toEqual({ obsolete: true });
    });

    it('压缩主题导入保留 Still 和其他官方模式参数', () => {
        const config = decompressConfig(compressConfig({ visualizerMode: 'still', visualizerBackgroundMode: 'common', useCoverColorBg: true, classicTuning: { wordSpacing: 0.85 }, visualizerTunings: { classic: { wordSpacing: 0.85 }, sonnet: { old: true } } }));
        expect(config.visualizerMode).toBe('still');
        expect(config.visualizerBackgroundMode).toBe('common');
        expect(config.visualizerTunings).toEqual({ classic: { wordSpacing: 0.85 }, sonnet: { old: true } });
        expect(config.useCoverColorBg).toBe(true);
    });
});
