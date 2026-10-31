import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CLASSIC_TUNING } from '@/types';
import classicTuning from '@/components/visualizer/classic/tuning';
import { readStoredTuning, writeStoredTuning } from '@/stores/visualizerSettingsPersistence';

// 保留已发布Classic存储键、合法旧值与损坏配置回退，不删除未知旧主题数据。
describe('Classic 持久化契约', () => {
    afterEach(() => vi.unstubAllGlobals());
    it('沿用已发布的存储键', () => expect(classicTuning.storage!.key).toBe('classic_tuning'));
    it.each([null, '{broken', '{}'])('空缺或损坏存储使用默认：%s', value => {
        vi.stubGlobal('window', {});
        vi.stubGlobal('localStorage', { getItem: () => value });
        expect(readStoredTuning(classicTuning as Required<typeof classicTuning>)).toEqual(DEFAULT_CLASSIC_TUNING);
    });
    it('读取并写回合法Classic配置', () => {
        const tuning = { ...DEFAULT_CLASSIC_TUNING, enableWordRotation: false, wordSpacing: 1.2 };
        const setItem = vi.fn();
        vi.stubGlobal('window', {});
        vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(tuning), setItem });
        expect(readStoredTuning(classicTuning as Required<typeof classicTuning>)).toEqual(tuning);
        writeStoredTuning('classic_tuning', tuning);
        expect(setItem).toHaveBeenCalledWith('classic_tuning', JSON.stringify(tuning));
    });
});
