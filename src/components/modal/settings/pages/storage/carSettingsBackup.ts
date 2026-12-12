import { getStoredVisualizerTunings } from '../../../../visualizer/tuningRegistry';
import { isThemeAnimationIntensity, isThemeGenerationSource } from '../../../../../services/themePreferences';
import { readStoredKey, removeStoredKey, setStoredString } from '../../../../../stores/storagePrimitives';
import { isCarUiScale } from '../../../../../stores/useCarSettingsStore';
import { isPlaybackEntryView } from '../../../../../stores/usePlaybackEntryViewStore';
import { isPlayerControlSlotActionId } from '../../../../../types/playerControlSlots';
import { isBuiltinVisualizerBackgroundMode, isBuiltinVisualizerMode } from '../../../../../types/visualizerModes';
import { resolveAudioEqualizerSettings } from '../../../../../utils/audioEqualizer';
import { normalizeFontWeight } from '../../../../../utils/fontStacks';
import { isVisualizerFrameRate } from '../../../../../utils/frameRateLimiter';
import { HEX_CARD_MIN_SCALE_BOUNDS } from '../../../../../utils/hexCardFalloff';
import { normalizeLocalLyricFormatOrder } from '../../../../../utils/lyrics/localLyricFormatOrder';
import { isLyricProviderSource } from '../../../../../utils/lyrics/lyricSources';
import { normalizeNowPlayingCardPosition } from '../../../../../utils/nowPlayingCardPosition';

// 车机备份只按白名单取值，不遍历本机存储。账号、歌曲、URL、路径、任意文本和原生启动偏好均留在本机。
const FORMAT = 'folia-car-settings';
const VERSION = 1;
export const MAX_BACKUP_BYTES = 1024 * 1024;
type Values = Record<string, unknown>;
type Rule = (value: unknown) => boolean;
const isRecord = (value: unknown): value is Values => typeof value === 'object' && value !== null && !Array.isArray(value);
const has = (values: Values, key: string) => Object.prototype.hasOwnProperty.call(values, key);
const flag = (value: unknown) => typeof value === 'boolean';
const choice = (...allowed: string[]): Rule => value => typeof value === 'string' && allowed.includes(value);
const between = (min: number, max: number): Rule => value => typeof value === 'number' && value >= min && value <= max;
const fontWeight: Rule = value => typeof value === 'number' && normalizeFontWeight(value) === value;
const fontStyle = choice('sans', 'serif', 'mono');
const libraryView = choice('wall', 'grid', 'mosaic');

/** 样式自己的读取器负责枚举和范围；再按默认值限定结构，拦截旧读取器透传的未知字段及素材信息。 */
const validTuning = (value: unknown, defaults: unknown, normalized: unknown, key = ''): boolean => {
    if (isRecord(defaults) && isRecord(normalized) && isRecord(value)) {
        return Object.entries(value).every(([field, item]) =>
            has(defaults, field) && validTuning(item, defaults[field], normalized[field], field));
    }
    if (Array.isArray(defaults)) {
        return Array.isArray(value) && (key !== 'layerImages' || value.length === 0)
            && JSON.stringify(value) === JSON.stringify(normalized);
    }
    if (value !== normalized) return false;
    if (key === 'colorScheme') return choice('default', 'swap', 'accentAll', 'primaryAll')(value);
    if (key === 'mode') return choice('clouds', 'corridor')(value);
    if (typeof value === 'number') return Number.isFinite(value) && (typeof defaults === 'number' || defaults === 'global');
    return (typeof value === 'boolean' || typeof value === 'string') && typeof value === typeof defaults;
};

const tunings: Record<string, Rule> = {};
for (const { storage, defaults } of getStoredVisualizerTunings()) {
    const valid: Rule = value => isRecord(value) && validTuning(value, defaults, storage.read(value));
    tunings[storage.key] = valid;
    // 凝彩背景也从旧版凝彩歌词键读取；已独立存储的同名主键始终使用自己的校验器。
    for (const key of storage.olderKeys ?? []) tunings[key] ??= valid;
}

// 一个分组既用于导出，也界定了导入和恢复默认能改动的键。兼容键和当前键必须一同恢复，避免下次启动迁回旧值。
const groups = {
    appearance: {
        car_ui_scale: isCarUiScale, default_theme_daylight: flag, follow_system_theme: flag,
        use_cover_color_bg: flag, static_mode: flag, disable_home_dynamic_background: flag,
        theme_animation_intensity: isThemeAnimationIntensity, theme_generation_source: isThemeGenerationSource,
        theme_auto_switch_enabled: flag, theme_auto_generate_enabled: flag, custom_theme_preferred: flag,
        visualizer_mode: isBuiltinVisualizerMode, visualizer_background_mode: isBuiltinVisualizerBackgroundMode,
        random_visualizer_mode_per_song: flag, disable_visualizer_geometric_background: flag, disable_visualizer_vignette: flag,
        random_visualizer_modes: value => Array.isArray(value) && value.length > 0
            && value.every(isBuiltinVisualizerMode) && new Set(value).size === value.length,
        background_opacity: between(0, 1), visualizer_opacity: between(0.2, 1),
    },
    styles: tunings,
    player: {
        playback_entry_view: isPlaybackEntryView, player_header_blur: flag,
        player_control_slot_primary: isPlayerControlSlotActionId, player_control_slot_secondary: isPlayerControlSlotActionId,
        hide_player_right_panel_button: flag, always_show_player_back_button: flag, hide_fullscreen_button: flag,
        show_open_panel_close_button: flag, stage_track_pill_mode: choice('auto', 'always', 'never'),
        stage_track_pill_on_home: flag, stage_track_pill_timeout_sec: between(3, 60),
        stage_track_pill_position: value => {
            const point = normalizeNowPlayingCardPosition(value);
            return value === null || (point !== null && isRecord(value) && Object.keys(value).length === 2
                && point.x === value.x && point.y === value.y);
        },
    },
    home: {
        android_directory_view: libraryView, android_library_view: libraryView, android_follow_playing: flag,
        grid3d_card_style: choice('card', 'image'), remember_home_card_position: flag,
        show_home_tab_playlist: flag, show_home_tab_radio: flag, show_home_tab_albums: flag,
        show_home_tab_local: flag, show_home_tab_explore: flag, gridview_square_cards: flag, gridview_full_bleed_cover: flag,
        gridview_min_card_scale: between(HEX_CARD_MIN_SCALE_BOUNDS.min, HEX_CARD_MIN_SCALE_BOUNDS.max),
        gridview_min_card_opacity: between(0, 1),
    },
    lyrics: {
        auto_use_best_lyric: flag, local_lyrics_priority: choice('online', 'local'),
        preferred_alternative_lyric_source: isLyricProviderSource, preferred_alternative_lyric_source_v2: isLyricProviderSource,
        local_lyric_format_order: value => JSON.stringify(normalizeLocalLyricFormatOrder(value)) === JSON.stringify(value),
        lyrics_staff_policy: choice('keep', 'smart', 'hide'), lyrics_staff_absorb_mode: choice('off', 'before', 'both'),
        lyrics_staff_min_dwell: between(0.6, 4), lyrics_font_style: fontStyle, lyrics_font_weight: fontWeight,
        lyrics_font_scale: between(0.85, 1.4), subtitle_font_inherits_lyrics: flag, subtitle_font_scale: between(0.85, 1.4),
        subtitle_font_style: fontStyle, subtitle_font_weight: fontWeight, hide_player_translation_subtitle: flag,
        subtitle_content_mode: choice('translation', 'romanization', 'both', 'none'), show_subtitle_translation: flag,
        subtitle_overlay_opacity: between(0.2, 1), subtitle_overlay_background: flag, subtitle_upcoming_lyrics_blur: flag,
        show_harmony_subtitle: flag, harmony_subtitle_background: flag,
    },
    playback: {
        default_audio_quality: choice('standard', 'high', 'ultra', 'lossless', 'hires'),
        queue_add_behavior: choice('next', 'append'), folia_auto_skip_unplayable: flag,
        audio_equalizer_settings: value => JSON.stringify(resolveAudioEqualizerSettings(value)) === JSON.stringify(value),
    },
    interaction: {
        grid_action_button_slide_target: choice('filter', 'command-palette'),
        queue_palette_keep_open: flag, visualizer_picker_keep_open: flag,
    },
    graphics: {
        visualizer_frame_rate: isVisualizerFrameRate, visualizer_glow_blur_quantize: flag,
        car_cover_load_concurrency: value => Number.isInteger(value) && between(1, 16)(value),
        reduce_motion_follow_system: flag, reduce_motion_collectionMorph: flag,
        reduce_motion_uiMicroMotion: flag, reduce_motion_settingsScroll: flag,
    },
    storage: { folia_enable_media_cache: flag, enable_media_cache: flag },
    general: { folia_app_language: choice('system', 'zh-CN', 'zh-TW', 'en', 'in', 'vi') },
} satisfies Record<string, Record<string, Rule>>;

export type CarBackupGroup = keyof typeof groups;
const groupIds = Object.keys(groups) as CarBackupGroup[];
type Change = { key: string; previous: string | null; next: string | null };
export type CarBackupPlan = {
    reset: boolean;
    skipped: number;
    groups: { id: CarBackupGroup; changes: Change[] }[];
};

/** 存储里的枚举是裸字符串，其他值使用 JSON 表示法。 */
const decode = (raw: string): unknown => {
    try { return JSON.parse(raw); } catch { return raw; }
};

/** 即使全是默认值也保留空组，以便另一台车机能恢复到相同的默认值。 */
export const buildCarSettingsBackup = (): string => {
    const settings: Values = {};
    for (const id of groupIds) {
        const values: Values = {};
        for (const [key, valid] of Object.entries<Rule>(groups[id])) {
            const raw = readStoredKey(key);
            if (raw === null) continue;
            const value = decode(raw);
            // 图层的文件名和素材 ID 属于本机，备份只携带绘制参数。
            if (key === 'tempera_tuning' && isRecord(value) && value.layerImages) value.layerImages = [];
            if (valid(value)) values[key] = value;
        }
        settings[id] = values;
    }
    return JSON.stringify({ format: FORMAT, version: VERSION, createdAt: new Date().toISOString(), settings }, null, 2);
};

/** 只预览。null 表示用户主动选择恢复默认，读取错误或空文件永远不能进入该分支。 */
export const planCarSettingsBackup = (text: string | null): CarBackupPlan => {
    const plan: CarBackupPlan = { reset: text === null, skipped: 0, groups: [] };
    let settings: Values;
    if (text === null) {
        settings = Object.fromEntries(groupIds.map(id => [id, {}]));
    } else {
        const parsed = decode(text);
        if (!isRecord(parsed) || parsed.format !== FORMAT || parsed.version !== VERSION || !isRecord(parsed.settings)) {
            throw new Error('车机设置备份格式或版本不匹配');
        }
        settings = parsed.settings;
        if (!groupIds.some(id => isRecord(settings[id]))) throw new Error('未找到车机设置分组');
        plan.skipped = Object.keys(settings).filter(id => !has(groups, id) || !isRecord(settings[id])).length;
    }
    for (const id of groupIds) {
        const incoming = settings[id];
        if (!isRecord(incoming)) continue;
        const changes: Change[] = [];
        const keys = Object.keys(incoming);
        const unknown = keys.filter(key => !has(groups[id], key)).length;
        plan.skipped += unknown;
        // 只有真正的空组代表全部默认，含有未知字段的外来分组不能触发整组清除。
        if (unknown > 0 && unknown === keys.length) continue;
        for (const [key, valid] of Object.entries<Rule>(groups[id])) {
            const present = has(incoming, key);
            let value = incoming[key];
            if (present && !valid(value)) {
                plan.skipped += 1;
                continue;
            }
            const previous = readStoredKey(key);
            if (key === 'tempera_tuning' && previous !== null) {
                const local = decode(previous);
                if (isRecord(local) && Array.isArray(local.layerImages) && local.layerImages.length) {
                    value = { ...(isRecord(value) ? value : {}), layerImages: local.layerImages };
                }
            }
            const next = value === undefined ? null : typeof value === 'string' ? value : JSON.stringify(value);
            if (next !== previous) changes.push({ key, previous, next });
        }
        if (changes.length) plan.groups.push({ id, changes });
    }
    return plan;
};

const write = (key: string, value: string | null) => value === null ? removeStoredKey(key) : setStoredString(key, value);

/** 只写确认过的分组。空间不足时按相反顺序撤销本次写入，不留下半份设置。 */
export const applyCarSettingsBackup = (plan: CarBackupPlan, selected: CarBackupGroup[]): number => {
    const written: Change[] = [];
    try {
        for (const { id, changes } of plan.groups) {
            if (!selected.includes(id)) continue;
            for (const change of changes) {
                if (readStoredKey(change.key) !== change.previous) throw new Error('预览后设置已更改，请重新选择');
                write(change.key, change.next);
                written.push(change);
            }
        }
    } catch (error) {
        for (const change of written.reverse()) write(change.key, change.previous);
        throw error;
    }
    console.info('[CarSettings] 已应用车机设置', { reset: plan.reset, groups: selected.length, changed: written.length });
    return written.length;
};
