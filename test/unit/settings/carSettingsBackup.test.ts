// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyCarSettingsBackup, buildCarSettingsBackup, planCarSettingsBackup } from '@/components/modal/settings/pages/storage/carSettingsBackup';
import { getStoredVisualizerTunings } from '@/components/visualizer/tuningRegistry';
import { DEFAULT_AUDIO_EQUALIZER_SETTINGS } from '@/utils/audioEqualizer';

// 仅使用 jsdom 的内存存储，验证确认前不落盘、分组覆盖边界及本机隐私。
const backup = (settings: unknown) => JSON.stringify({ format: 'folia-car-settings', version: 1, settings });

describe('车机设置备份', () => {
    beforeEach(() => localStorage.clear());

    it('保留默认空组，往返传输车机选项、枚举、布尔与数值', () => {
        const values = {
            android_follow_playing: 'true', android_directory_view: 'wall', car_ui_scale: '110',
            visualizer_picker_keep_open: 'true', visualizer_frame_rate: '24', car_cover_load_concurrency: '8',
            random_visualizer_modes: '["classic","monet"]', folia_enable_media_cache: 'false',
            audio_equalizer_settings: JSON.stringify(DEFAULT_AUDIO_EQUALIZER_SETTINGS),
        };
        for (const [key, value] of Object.entries(values)) localStorage.setItem(key, value);
        const text = buildCarSettingsBackup();
        expect(JSON.parse(text).settings.lyrics).toEqual({});
        expect(planCarSettingsBackup(text).groups).toEqual([]);
        localStorage.clear();
        const plan = planCarSettingsBackup(text);
        expect(plan.skipped).toBe(0);
        expect(localStorage.length).toBe(0);
        expect(applyCarSettingsBackup(plan, plan.groups.map(group => group.id))).toBe(Object.keys(values).length);
        for (const [key, value] of Object.entries(values)) expect(localStorage.getItem(key)).toBe(value);
    });

    it('仅导出已登记的偏好，过滤未知字段及伪装在设置里的私人数据', () => {
        const privateKeys = ['user_token', 'cookie', 'api_key', 'navidrome_config', 'last_song', 'player_volume',
            'url_background_list', 'lyrics_filter_rules', 'lyrics_custom_font', 'folia_auto_play_on_launch'];
        for (const key of privateKeys) localStorage.setItem(key, 'private-marker');
        localStorage.setItem('default_audio_quality', 'private-marker');
        localStorage.setItem('stage_track_pill_position', '{"url":"private-marker","token":"private-marker"}');
        localStorage.setItem('cadenza_tuning', '{"token":"private-marker"}');
        localStorage.setItem('tilt_tuning', '{"colorScheme":"private-marker"}');
        localStorage.setItem('tempera_tuning', '{"layerImages":[{"name":"private-marker"}],"showBlocks":false}');
        const text = buildCarSettingsBackup();
        expect(text).not.toContain('private-marker');
        expect(JSON.parse(text).settings.styles.tempera_tuning).toEqual({ layerImages: [], showBlocks: false });
        const reset = planCarSettingsBackup(null);
        applyCarSettingsBackup(reset, reset.groups.map(group => group.id));
        for (const key of privateKeys) expect(localStorage.getItem(key)).toBe('private-marker');
        expect(JSON.parse(localStorage.getItem('tempera_tuning')!).layerImages).toEqual([{ name: 'private-marker' }]);
    });

    it('样式注册表中的合法参数随备份保存，导入后不重复提示变更', () => {
        const tunings = getStoredVisualizerTunings();
        for (const { storage, defaults } of tunings) localStorage.setItem(storage.key, JSON.stringify(defaults));
        const text = buildCarSettingsBackup();
        expect(Object.keys(JSON.parse(text).settings.styles).sort()).toEqual(tunings.map(item => item.storage.key).sort());
        localStorage.clear();
        expect(applyCarSettingsBackup(planCarSettingsBackup(text), ['styles'])).toBe(tunings.length);
        expect(planCarSettingsBackup(text).groups).toHaveLength(0);
    });

    it('空组恢复默认，未勾选或未出现的分组不变，错误值保留原设置', () => {
        localStorage.setItem('android_library_view', 'grid');
        localStorage.setItem('car_ui_scale', '120');
        localStorage.setItem('queue_add_behavior', 'next');
        localStorage.setItem('folia_enable_media_cache', 'true');
        const plan = planCarSettingsBackup(backup({
            home: {}, appearance: { car_ui_scale: '110', follow_system_theme: true },
            playback: { queue_add_behavior: 'append' }, storage: { password: 'private-marker' },
        }));
        expect(plan.skipped).toBe(2);
        expect(applyCarSettingsBackup(plan, [])).toBe(0);
        expect(applyCarSettingsBackup(plan, ['home', 'appearance', 'storage'])).toBe(2);
        expect(localStorage.getItem('android_library_view')).toBeNull();
        expect(localStorage.getItem('car_ui_scale')).toBe('120');
        expect(localStorage.getItem('follow_system_theme')).toBe('true');
        expect(localStorage.getItem('queue_add_behavior')).toBe('next');
        expect(localStorage.getItem('folia_enable_media_cache')).toBe('true');
        expect(localStorage.getItem('password')).toBeNull();
    });

    it('恢复默认只处理勾选分组和其兼容键', () => {
        localStorage.setItem('enable_media_cache', 'false');
        localStorage.setItem('folia_enable_media_cache', 'false');
        localStorage.setItem('car_ui_scale', '110');
        expect(applyCarSettingsBackup(planCarSettingsBackup(null), ['storage'])).toBe(2);
        expect(localStorage.getItem('car_ui_scale')).toBe('110');
        expect(localStorage.length).toBe(1);
    });

    it.each(['', 'null', '[]', '{}', backup({}), backup({ home: [] }), backup({ home: {} }).replace('"version":1', '"version":2')])(
        '拒绝损坏、无效或不兼容的文件 %s', text => expect(() => planCarSettingsBackup(text)).toThrow(),
    );

    it('拒绝越界与错误分组，不能把错误值当默认值删除', () => {
        localStorage.setItem('car_cover_load_concurrency', '2');
        localStorage.setItem('visualizer_frame_rate', '30');
        const plan = planCarSettingsBackup(backup({
            graphics: { visualizer_frame_rate: 500, car_cover_load_concurrency: -1, car_ui_scale: 110 },
            appearance: { car_ui_scale: 500, random_visualizer_modes: ['not-a-mode'] },
        }));
        expect(plan.groups).toEqual([]);
        expect(plan.skipped).toBe(5);
    });

    it('写入失败回退已处理的键', () => {
        localStorage.setItem('car_ui_scale', '100');
        const plan = planCarSettingsBackup(backup({ appearance: { car_ui_scale: 110, follow_system_theme: true } }));
        const set = Storage.prototype.setItem;
        const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
            if (key === 'follow_system_theme') throw new Error('quota');
            set.call(this, key, value);
        });
        try {
            expect(() => applyCarSettingsBackup(plan, ['appearance'])).toThrow('quota');
            expect(localStorage.getItem('car_ui_scale')).toBe('100');
        } finally {
            spy.mockRestore();
        }
    });
});
