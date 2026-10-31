import { describe, expect, it } from 'vitest';
import { compressConfig, decompressConfig } from '@/utils/appearanceCodec';
import { DEFAULT_CLASSIC_TUNING } from '@/types';

// 主题配色、字体与Classic设置继续使用原短码键，旧效果由兼容测试覆盖回退。
describe('保留的外观配置导入导出', () => {
    const theme = { name: '夜间金色', backgroundColor: '#111111', primaryColor: '#ffffff', accentColor: '#ffcc00', secondaryColor: '#888888', fontStyle: 'sans', animationIntensity: 'normal', wordColors: [], lyricsIcons: [] };
    const config = { theme: { light: theme, dark: theme }, visualizerMode: 'still', visualizerBackgroundMode: 'common', useCoverColorBg: true, backgroundOpacity: 0.8, visualizerOpacity: 0.95, lyricsFontScale: 1.2, lyricsFontWeight: 650, subtitleFontInheritsLyrics: false, subtitleFontScale: 1.1, subtitleContentMode: 'both', showHarmonySubtitle: true, classicTuning: DEFAULT_CLASSIC_TUNING, visualizerTunings: { classic: DEFAULT_CLASSIC_TUNING } };
    it('短码往返保留主题与视觉参数', () => {
        const code = compressConfig(config);
        expect(code.startsWith('folia-theme://')).toBe(true);
        expect(decompressConfig(code)).toMatchObject(config);
    });
    it('原始JSON往返保留主题、字体和歌词参数', () => expect(decompressConfig(JSON.stringify(config))).toEqual(config));
    it('拒绝无效JSON和不含配置字段的内容', () => {
        expect(() => decompressConfig('{broken')).toThrow();
        expect(() => decompressConfig('{"unknown":true}')).toThrow();
    });
});
