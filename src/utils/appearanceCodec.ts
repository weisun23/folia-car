import { normalizeNowPlayingCardPosition } from './nowPlayingCardPosition';
import { type DualTheme, type Theme } from '../types';
import { DEFAULT_VISUALIZER_BACKGROUND_MODE, DEFAULT_VISUALIZER_MODE, isBuiltinVisualizerBackgroundMode, isBuiltinVisualizerMode } from '../types/visualizerModes';
import { normalizeRandomVisualizerModes } from './randomVisualizerModes';

// src/utils/appearanceCodec.ts
// The shareable appearance config codec: theme + visual settings <-> the minified `folia-theme://`
// shortcode carried by config codes and by the OBS URL's cfg param. Lifted out of the settings
// subview so the OBS URL builder and the overlay parser can read it without importing a React
// component. Keep it a leaf: no store, no services, no components.

export const compressTheme = (t: Theme): any => ({
    n: t.name,
    bg: t.backgroundColor,
    pc: t.primaryColor,
    ac: t.accentColor,
    sc: t.secondaryColor,
    tfs: t.fontStyle,
    tff: t.fontFamily,
    ai: t.animationIntensity,
    wc: t.wordColors,
    li: t.lyricsIcons,
    pv: t.provider,
    tds: t.description,
});

export const decompressTheme = (o: any): Theme => ({
    name: o.n || 'Imported Theme',
    backgroundColor: o.bg || '#000000',
    primaryColor: o.pc || '#ffffff',
    accentColor: o.ac || '#ffffff',
    secondaryColor: o.sc || '#888888',
    fontStyle: o.tfs || 'sans',
    fontFamily: o.tff,
    animationIntensity: o.ai || 'normal',
    wordColors: o.wc || [],
    lyricsIcons: o.li || [],
    provider: o.pv,
    description: o.tds || '',
});

const compressClassic = (t: any): any => ({
    ewr: t.enableWordRotation,
    bfm: t.breathingFloatMultiplier,
    ull: t.useLegacyLayout,
    cws: t.wordSpacing,
});
const decompressClassic = (o: any): any => ({
    enableWordRotation: o.ewr !== undefined ? o.ewr : true,
    breathingFloatMultiplier: o.bfm !== undefined ? o.bfm : 1,
    useLegacyLayout: o.ull,
    wordSpacing: o.cws,
});

const RETIRED_VISUAL_FIELDS = ['cadenzaTuning', 'cappellaTuning', 'claddaghTuning', 'dioramaTuning', 'fumeTuning', 'hanabiTuning', 'lumiereTuning', 'monetTuning', 'partitaTuning', 'pendoloTuning', 'sonnetTuning', 'temperaTuning', 'tiltTuning', 'monetBackgroundTuning', 'nomandBackgroundTuning', 'latentBackgroundTuning', 'soraBackgroundTuning', 'smartBeat', 'disableVisualizerVignette', 'disableVisualizerGeometricBackground', 'urlBackgroundList', 'urlBackgroundSelectedId'];

// 旧主题保留配色与通用参数，废弃效果回退到车机实现；不改写用户的主题存储。
const normalizeRetainedConfig = (config: any): any => {
    if (config.visualizerMode !== undefined && !isBuiltinVisualizerMode(config.visualizerMode) && !String(config.visualizerMode).startsWith('mod:')) config.visualizerMode = DEFAULT_VISUALIZER_MODE;
    if (config.visualizerBackgroundMode !== undefined && !isBuiltinVisualizerBackgroundMode(config.visualizerBackgroundMode) && !String(config.visualizerBackgroundMode).startsWith('mod:')) config.visualizerBackgroundMode = DEFAULT_VISUALIZER_BACKGROUND_MODE;
    if (config.visualizerTunings && typeof config.visualizerTunings === 'object') config.visualizerTunings = config.visualizerTunings.classic ? { classic: config.visualizerTunings.classic } : {};
    for (const field of RETIRED_VISUAL_FIELDS) delete config[field];
    return config;
};

export const compressConfig = (config: any): string => {
    const minified: any = {};
    if (config.theme) {
        minified.t = {
            l: compressTheme(config.theme.light),
            d: compressTheme(config.theme.dark),
        };
    }
    if (config.visualizerMode) minified.vm = config.visualizerMode;
    if (config.randomVisualizerModePerSong !== undefined) minified.rvms = config.randomVisualizerModePerSong;
    if (config.randomVisualizerModes !== undefined) minified.rvm = normalizeRandomVisualizerModes(config.randomVisualizerModes);
    if (config.visualizerBackgroundMode) minified.vbm = config.visualizerBackgroundMode;
    if (config.backgroundOpacity !== undefined) minified.bo = config.backgroundOpacity;
    if (config.useCoverColorBg !== undefined) minified.ccb = config.useCoverColorBg;
    if (config.staticMode !== undefined) minified.stm = config.staticMode;
    if (config.visualizerOpacity !== undefined) minified.vo = config.visualizerOpacity;
    if (config.hidePlayerTranslationSubtitle !== undefined) minified.hpts = config.hidePlayerTranslationSubtitle;
    if (config.showSubtitleTranslation !== undefined) minified.sst = config.showSubtitleTranslation;
    if (config.subtitleContentMode !== undefined) minified.scm = config.subtitleContentMode;
    if (config.subtitleOverlayBackground !== undefined) minified.sob = config.subtitleOverlayBackground;
    if (config.subtitleUpcomingLyricsBlur !== undefined) minified.sulb = config.subtitleUpcomingLyricsBlur;
    if (config.subtitleOverlayOpacity !== undefined) minified.soo = config.subtitleOverlayOpacity;
    if (config.showHarmonySubtitle !== undefined) minified.shs = config.showHarmonySubtitle;
    if (config.harmonySubtitleBackground !== undefined) minified.hsb = config.harmonySubtitleBackground;
    if (config.lyricsFontStyle) minified.lfs = config.lyricsFontStyle;
    if (config.lyricsFontScale !== undefined) minified.lfn = config.lyricsFontScale;
    if (config.lyricsFontWeight !== undefined) minified.lfw = config.lyricsFontWeight;
    if (config.lyricsFontFallbackFamilies?.length) minified.lff = config.lyricsFontFallbackFamilies;
    if (config.lyricsCustomFontFamily) minified.lcf = config.lyricsCustomFontFamily;
    if (config.subtitleFontInheritsLyrics !== undefined) minified.sfi = config.subtitleFontInheritsLyrics;
    if (config.subtitleFontScale !== undefined) minified.sfsz = config.subtitleFontScale;
    if (config.subtitleFontStyle) minified.sfs = config.subtitleFontStyle;
    if (config.subtitleFontWeight !== undefined) minified.sfw = config.subtitleFontWeight;
    if (config.subtitleFontFamily) minified.sff = config.subtitleFontFamily;
    if (config.subtitleFontFallbackFamilies?.length) minified.sfff = config.subtitleFontFallbackFamilies;

    if (config.visualizerTunings) minified.vt = config.visualizerTunings;
    // Frozen: the 13 lyric-style tunings below predate the visualizerTunings bundle, which carries any
    // new style. Do not add a lyric style here.
    if (config.classicTuning) minified.ct = compressClassic(config.classicTuning);
    // Folium param values are already plain JSON keyed by scope; stored as-is.
    if (config.foliumParams) minified.fp = config.foliumParams;
    if (config.songThemeAutoSwitchEnabled !== undefined) minified.stas = config.songThemeAutoSwitchEnabled;
    if (config.songThemeAutoGenerateEnabled !== undefined) minified.stag = config.songThemeAutoGenerateEnabled;
    if (config.themeGenerationSource !== undefined) minified.tgs = config.themeGenerationSource;
    if (config.followSystemTheme !== undefined) minified.fst = config.followSystemTheme;
    if (config.stageTrackPillMode !== undefined) minified.stp = config.stageTrackPillMode;
    if (config.stageTrackPillTimeoutSec !== undefined) minified.stpt = config.stageTrackPillTimeoutSec;
    if (config.stageTrackPillOnHome !== undefined) minified.stph = config.stageTrackPillOnHome;
    if (config.stageTrackPillPosition !== undefined) minified.stpp = normalizeNowPlayingCardPosition(config.stageTrackPillPosition);
    if (config.playerHeaderBlur !== undefined) minified.phb = config.playerHeaderBlur;

    const jsonStr = JSON.stringify(minified);
    const bytes = new TextEncoder().encode(jsonStr);
    const binaryString = Array.from(bytes, byte => String.fromCharCode(byte)).join('');
    const base64 = btoa(binaryString);
    return `folia-theme://${base64}`;
};

/**
 * Decodes and restores a configuration object from either raw JSON or a compressed base64 string starting with 'folia-theme://'.
 */
export const decompressConfig = (str: string): any => {
    let parsed: any = null;
    const trimmed = str.trim();
    const isCompressedShortcode = trimmed.startsWith('folia-theme://');
    if (isCompressedShortcode) {
        const base64 = trimmed.slice('folia-theme://'.length);
        const binaryString = atob(base64);
        const bytes = Uint8Array.from(binaryString, char => char.charCodeAt(0));
        const jsonStr = new TextDecoder().decode(bytes);
        parsed = JSON.parse(jsonStr);
    } else {
        parsed = JSON.parse(trimmed);
    }

    if (!parsed || typeof parsed !== 'object') {
        throw new Error('Invalid format');
    }

    const isMinified = isCompressedShortcode
        || parsed.t !== undefined
        || parsed.vm !== undefined
        || parsed.rvms !== undefined
        || parsed.rvm !== undefined
        || parsed.ccb !== undefined
        || parsed.dvgb !== undefined
        || parsed.dvv !== undefined
        || parsed.stm !== undefined
        || parsed.soo !== undefined
        || parsed.ct !== undefined
        || parsed.cat !== undefined
        || parsed.dot !== undefined
        || parsed.nbt !== undefined
        || parsed.lbt !== undefined
        || parsed.hpts !== undefined
        || parsed.sst !== undefined
        || parsed.sob !== undefined
        || parsed.shs !== undefined
        || parsed.hsb !== undefined
        || parsed.lfw !== undefined
        || parsed.sfw !== undefined
        || parsed.lff !== undefined
        || parsed.sfi !== undefined
        || parsed.pdt !== undefined
        || parsed.snt !== undefined
        || parsed.smb !== undefined
        || parsed.fst !== undefined
        // The now playing card's three keys. Listed like the rest so a hand-written JSON that only
        // carries the card is still recognised as the minified shape rather than falling through to
        // the long-name branch, where none of them is a valid key.
        || parsed.stp !== undefined
        || parsed.stpt !== undefined
        || parsed.stph !== undefined
        || parsed.stpp !== undefined
        // The bravais wall's collection stack edges, info strip and backdrop, for the same reason.
        || parsed.lwse !== undefined
        || parsed.lwsc !== undefined
        || parsed.lwss !== undefined
        || parsed.lwbl !== undefined
        || parsed.lwbb !== undefined
        || parsed.lwsd !== undefined
        || parsed.phb !== undefined;
    if (isMinified) {
        const decompressed: any = {};
        if (parsed.t) {
            decompressed.theme = {
                light: decompressTheme(parsed.t.l),
                dark: decompressTheme(parsed.t.d),
            };
        }
        if (parsed.vm) decompressed.visualizerMode = parsed.vm;
        if (parsed.rvms !== undefined) decompressed.randomVisualizerModePerSong = parsed.rvms;
        if (parsed.rvm !== undefined) decompressed.randomVisualizerModes = normalizeRandomVisualizerModes(parsed.rvm);
        if (parsed.vbm) decompressed.visualizerBackgroundMode = parsed.vbm;
        if (parsed.bo !== undefined) decompressed.backgroundOpacity = parsed.bo;
        if (parsed.ccb !== undefined) decompressed.useCoverColorBg = parsed.ccb;
        if (parsed.stm !== undefined) decompressed.staticMode = parsed.stm;
        if (parsed.vo !== undefined) decompressed.visualizerOpacity = parsed.vo;
        if (parsed.hpts !== undefined) decompressed.hidePlayerTranslationSubtitle = parsed.hpts;
        if (parsed.sst !== undefined) decompressed.showSubtitleTranslation = parsed.sst;
        if (parsed.scm !== undefined) decompressed.subtitleContentMode = parsed.scm;
        if (parsed.sob !== undefined) decompressed.subtitleOverlayBackground = parsed.sob;
        if (parsed.sulb !== undefined) decompressed.subtitleUpcomingLyricsBlur = parsed.sulb;
        if (parsed.soo !== undefined) decompressed.subtitleOverlayOpacity = parsed.soo;
        if (parsed.shs !== undefined) decompressed.showHarmonySubtitle = parsed.shs;
        if (parsed.hsb !== undefined) decompressed.harmonySubtitleBackground = parsed.hsb;
        if (parsed.lfs) decompressed.lyricsFontStyle = parsed.lfs;
        if (parsed.lfn !== undefined) decompressed.lyricsFontScale = parsed.lfn;
        if (parsed.lfw !== undefined) decompressed.lyricsFontWeight = parsed.lfw;
        if (parsed.lff) decompressed.lyricsFontFallbackFamilies = parsed.lff;
        if (parsed.lcf) decompressed.lyricsCustomFontFamily = parsed.lcf;
        if (parsed.sfi !== undefined) decompressed.subtitleFontInheritsLyrics = parsed.sfi;
        if (parsed.sfsz !== undefined) decompressed.subtitleFontScale = parsed.sfsz;
        if (parsed.sfs) decompressed.subtitleFontStyle = parsed.sfs;
        if (parsed.sfw !== undefined) decompressed.subtitleFontWeight = parsed.sfw;
        if (parsed.sff) decompressed.subtitleFontFamily = parsed.sff;
        if (parsed.sfff) decompressed.subtitleFontFallbackFamilies = parsed.sfff;

        // Frozen: the 13 lyric-style tunings below predate the visualizerTunings bundle, which carries any
        // new style. Do not add a lyric style here.
        if (parsed.ct) decompressed.classicTuning = decompressClassic(parsed.ct);
        if (parsed.vt) decompressed.visualizerTunings = parsed.vt;
        if (parsed.fp) decompressed.foliumParams = parsed.fp;
        if (parsed.stas !== undefined) decompressed.songThemeAutoSwitchEnabled = parsed.stas;
        if (parsed.stag !== undefined) decompressed.songThemeAutoGenerateEnabled = parsed.stag;
        if (parsed.tgs !== undefined) decompressed.themeGenerationSource = parsed.tgs;
        if (parsed.fst !== undefined) decompressed.followSystemTheme = parsed.fst;
        if (parsed.stp !== undefined) decompressed.stageTrackPillMode = parsed.stp;
        if (parsed.stpt !== undefined) decompressed.stageTrackPillTimeoutSec = parsed.stpt;
        if (parsed.stph !== undefined) decompressed.stageTrackPillOnHome = parsed.stph;
        if (parsed.stpp !== undefined) decompressed.stageTrackPillPosition = normalizeNowPlayingCardPosition(parsed.stpp);
        if (parsed.phb !== undefined) decompressed.playerHeaderBlur = parsed.phb;

        return normalizeRetainedConfig(decompressed);
    } else {
        // Frozen: the 13 lyric-style tunings in this list predate the visualizerTunings bundle, which carries any
        // new style. Do not add a lyric style here.
        const validKeys = [
            'theme', 'visualizerMode', 'randomVisualizerModePerSong', 'randomVisualizerModes', 'visualizerBackgroundMode', 'backgroundOpacity',
            'useCoverColorBg', 'disableVisualizerGeometricBackground', 'disableVisualizerVignette', 'staticMode',
            'visualizerOpacity', 'hidePlayerTranslationSubtitle', 'showSubtitleTranslation', 'subtitleContentMode',
            'subtitleOverlayBackground', 'subtitleUpcomingLyricsBlur', 'subtitleOverlayOpacity',
            'showHarmonySubtitle', 'harmonySubtitleBackground',
            'lyricsFontStyle', 'lyricsFontScale', 'lyricsFontWeight', 'lyricsFontFallbackFamilies',
            'subtitleFontInheritsLyrics', 'subtitleFontScale', 'subtitleFontStyle', 'subtitleFontWeight', 'subtitleFontFamily',
            'subtitleFontFallbackFamilies', 'visualizerTunings', 'classicTuning',
            'cadenzaTuning', 'partitaTuning', 'fumeTuning', 'claddaghTuning', 'cappellaTuning',
            'tiltTuning', 'dioramaTuning', 'monetBackgroundTuning', 'nomandBackgroundTuning', 'latentBackgroundTuning', 'soraBackgroundTuning', 'monetTuning',
            'pendoloTuning', 'sonnetTuning', 'smartBeat', 'temperaTuning', 'lumiereTuning', 'foliumParams',
            'urlBackgroundList', 'urlBackgroundSelectedId',
            'songThemeAutoSwitchEnabled', 'songThemeAutoGenerateEnabled', 'themeGenerationSource', 'followSystemTheme',
            'stageTrackPillMode', 'stageTrackPillTimeoutSec', 'stageTrackPillOnHome', 'stageTrackPillPosition',
            'playerHeaderBlur',
        ];
        const hasValidKey = validKeys.some(k => parsed[k] !== undefined);
        if (!hasValidKey) {
            throw new Error('Invalid visual settings configuration');
        }
        if (parsed.randomVisualizerModes !== undefined) {
            parsed.randomVisualizerModes = normalizeRandomVisualizerModes(parsed.randomVisualizerModes);
        }
        if (parsed.stageTrackPillPosition !== undefined) {
            parsed.stageTrackPillPosition = normalizeNowPlayingCardPosition(parsed.stageTrackPillPosition);
        }
        return normalizeRetainedConfig(parsed);
    }
};

export const readSavedCustomTheme = (): DualTheme | undefined => {
    if (typeof window === 'undefined') return undefined;
    const saved = localStorage.getItem('custom_dual_theme');
    if (!saved) return undefined;
    try {
        return JSON.parse(saved) as DualTheme;
    } catch {
        return undefined;
    }
};
