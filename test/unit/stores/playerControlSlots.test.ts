import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_PLAYER_CONTROL_SLOT_SECONDARY, PLAYER_CONTROL_SLOT_ACTION_IDS, isPlayerControlSlotActionId } from '@/types/playerControlSlots';
import { PLAYER_CONTROL_SLOT_OPTIONS, resolvePlayerControlSlot, type PlayerControlSlotContext } from '@/components/floating-player/playerControlSlotActions';

const context = (): PlayerControlSlotContext => ({
    loopMode: 'off', onToggleLoop: vi.fn(), onPrev: vi.fn(), onNext: vi.fn(), canPrev: false, canNext: true,
    onShuffle: vi.fn(), canShuffle: false, onLike: vi.fn(), isLiked: true, likeDisabled: false,
    invokeCommandById: vi.fn(), canInvokeCommandById: vi.fn(() => false),
});

describe('播放栏动作迁移与能力限制', () => {
    it('移除时间线选项并以队列作为第二槽默认值', () => {
        expect(isPlayerControlSlotActionId('lyrics-timeline')).toBe(false);
        expect(PLAYER_CONTROL_SLOT_ACTION_IDS).not.toContain('lyrics-timeline');
        expect(PLAYER_CONTROL_SLOT_OPTIONS.map(option => option.id)).not.toContain('lyrics-timeline');
        expect(DEFAULT_PLAYER_CONTROL_SLOT_SECONDARY).toBe('queue');
    });

    it('无效或遗留动作安全回退队列而不打开时间线', () => {
        const input = context();
        const resolved = resolvePlayerControlSlot('lyrics-timeline' as never, input);
        expect(resolved.labelKey).toBe('options.playerControlSlotAction_queue');
        expect(resolved.disabled).toBe(true);
        resolved.onActivate();
        expect(input.invokeCommandById).toHaveBeenCalledWith('queue');
    });

    it('保留上一首、下一首、随机与命令的实时能力限制', () => {
        const input = context();
        expect(resolvePlayerControlSlot('prev', input).disabled).toBe(true);
        expect(resolvePlayerControlSlot('next', input).disabled).toBe(false);
        expect(resolvePlayerControlSlot('shuffle', input).disabled).toBe(true);
        expect(resolvePlayerControlSlot('volume', input).disabled).toBe(true);
        expect(resolvePlayerControlSlot('like', input).active).toBe(true);
        resolvePlayerControlSlot('next', input).onActivate();
        expect(input.onNext).toHaveBeenCalledOnce();
    });
});
