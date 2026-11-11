import { afterEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_VISUALIZER_BACKGROUND_MODES, BUILTIN_VISUALIZER_MODES } from '../../../src/types/visualizerModes';
import { VISUALIZER_REGISTRY } from '../../../src/components/visualizer/registry';
import { VISUALIZER_BACKGROUND_REGISTRY } from '../../../src/components/visualizer/backgrounds/registry';
import { readStoredVisualizerBackgroundMode, readStoredVisualizerFrameRate, readStoredVisualizerMode } from '../../../src/stores/visualizerSettingsPersistence';
import { compressConfig, decompressConfig } from '../../../src/utils/appearanceCodec';

/** 验证恢复模式的历史配置可以继续选择，首次启动仍使用轻量默认值。 */
describe('官方歌词与背景恢复', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('完整注册十七种歌词和七种背景', () => {
        expect(VISUALIZER_REGISTRY.map(entry => entry.mode).sort()).toEqual([...BUILTIN_VISUALIZER_MODES].sort());
        expect(VISUALIZER_REGISTRY).toHaveLength(17);
        expect(VISUALIZER_BACKGROUND_REGISTRY.map(entry => entry.mode).sort()).toEqual([...BUILTIN_VISUALIZER_BACKGROUND_MODES].sort());
        expect(VISUALIZER_BACKGROUND_REGISTRY).toHaveLength(7);
    });

    it('两种新增样式已注册，町景使用固定低画质默认', async () => {
        const { DEFAULT_MACHI_TUNING } = await import('../../../src/components/visualizer/machi/types');
        expect(DEFAULT_MACHI_TUNING.quality).toMatchObject({ renderScale: 0.75, antialias: 'off', shadows: 'off', reflections: 'off', glow: false, adaptive: false });
        expect(VISUALIZER_REGISTRY.find(entry => entry.mode === 'nebbia')).toBeDefined();
        expect(VISUALIZER_REGISTRY.find(entry => entry.mode === 'machi')).toBeDefined();
    });

    it('新增样式归一化保留历史调节并修复越界值', async () => {
        const { normalizeMachiTuning } = await import('../../../src/components/visualizer/machi/machiTuning');
        const { normalizeNebbiaTuning } = await import('../../../src/components/visualizer/nebbia/tuning');
        expect(normalizeMachiTuning({ quality: { renderScale: 0.5, antialias: 'fxaa', shadows: 'low', adaptive: true }, motionSpeed: 99 })).toMatchObject({ quality: { renderScale: 0.5, antialias: 'fxaa', shadows: 'low', adaptive: true }, motionSpeed: 3 });
        expect(normalizeNebbiaTuning({ appearMode: 'write', fadeMode: 'mix', resolution: 1.5, mist: -1 })).toMatchObject({ appear: ['write'], fade: ['fog', 'fingers'], render: { scale: 1.5 }, mist: 0.2 });
    });

    it('没有保存偏好时默认经典歌词和每秒三十帧', () => {
        vi.stubGlobal('window', {});
        vi.stubGlobal('localStorage', { getItem: () => null });
        expect(readStoredVisualizerMode()).toBe('classic');
        expect(readStoredVisualizerBackgroundMode()).toBeNull();
        expect(readStoredVisualizerFrameRate()).toBe(30);
    });

    it('恢复历史保存的重样式、背景和用户帧率', () => {
        const values: Record<string, string> = { visualizer_mode: 'sonnet', visualizer_background_mode: 'nomand', visualizer_frame_rate: '60' };
        vi.stubGlobal('window', {});
        vi.stubGlobal('localStorage', { getItem: (key: string) => values[key] ?? null });
        expect(readStoredVisualizerMode()).toBe('sonnet');
        expect(readStoredVisualizerBackgroundMode()).toBe('nomand');
        expect(readStoredVisualizerFrameRate()).toBe(60);
    });

    it('旧短码保持官方可分享的歌词参数、背景参数和字幕配置', () => {
        const config = {
            visualizerMode: 'pendolo', visualizerBackgroundMode: 'monet',
            pendoloTuning: { showGearDecor: 'full', enableLineGlow: true },
            claddaghTuning: { ellipseTiltDeg: 20 },
            monetBackgroundTuning: { backgroundOverlayOpacity: 0.4 },
            visualizerTunings: { hanabi: { bloom: 0.4 } }, showSubtitleTranslation: false,
            subtitleOverlayBackground: false, subtitleContentMode: 'both', disableVisualizerVignette: true,
            urlBackgroundList: [{ id: 'saved', name: '图片', type: 'image', url: 'https://example.com/bg.jpg' }],
        };
        const restored = decompressConfig(compressConfig(config));
        expect(restored).toMatchObject(config);
    });
});
