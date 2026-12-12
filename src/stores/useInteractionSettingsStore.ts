import { create } from 'zustand';
import { getStoredBoolean, getStoredString, setStoredBoolean, setStoredString } from './storagePrimitives';

// 触摸网格滑动入口与队列命令菜单的交互偏好。
export type GridActionButtonSlideTarget = 'filter' | 'command-palette';
const SLIDE_TARGET_KEY = 'grid_action_button_slide_target';
const QUEUE_PALETTE_KEEP_OPEN_KEY = 'queue_palette_keep_open';
const VISUALIZER_PICKER_KEEP_OPEN_KEY = 'visualizer_picker_keep_open';

export type InteractionSettingsState = {
    gridActionButtonSlideTarget: GridActionButtonSlideTarget;
    /** 触摸选歌后保留队列菜单和查询条件。 */
    queuePaletteKeepOpen: boolean;
    /** 连续切换歌词样式时保留选择器及筛选条件。 */
    visualizerPickerKeepOpen: boolean;
    setGridActionButtonSlideTarget: (target: GridActionButtonSlideTarget) => void;
    setQueuePaletteKeepOpen: (enable: boolean) => void;
    setVisualizerPickerKeepOpen: (enable: boolean) => void;
};

export const useInteractionSettingsStore = create<InteractionSettingsState>((set) => ({
    gridActionButtonSlideTarget: getStoredString(SLIDE_TARGET_KEY, 'filter') === 'command-palette' ? 'command-palette' : 'filter',
    queuePaletteKeepOpen: getStoredBoolean(QUEUE_PALETTE_KEEP_OPEN_KEY, false),
    visualizerPickerKeepOpen: getStoredBoolean(VISUALIZER_PICKER_KEEP_OPEN_KEY, false),
    setGridActionButtonSlideTarget: target => {
        setStoredString(SLIDE_TARGET_KEY, target);
        set({ gridActionButtonSlideTarget: target });
    },
    setQueuePaletteKeepOpen: enable => {
        setStoredBoolean(QUEUE_PALETTE_KEEP_OPEN_KEY, enable);
        set({ queuePaletteKeepOpen: enable });
    },
    setVisualizerPickerKeepOpen: enable => {
        setStoredBoolean(VISUALIZER_PICKER_KEEP_OPEN_KEY, enable);
        set({ visualizerPickerKeepOpen: enable });
        console.log('[Interaction] 歌词样式选择后保持打开', { enable });
    },
}));
