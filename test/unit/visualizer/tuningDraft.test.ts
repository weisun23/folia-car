import { describe, expect, it, vi } from 'vitest';
import { getVisualizerTuning } from '@/components/visualizer/tuningRegistry';
import {
    createSaveGate,
    shownTuning,
    styleDraftTarget,
    withChange,
    withoutDraft,
    type TuningDrafts,
} from '@/components/visualizer/window/tuningDraft';
import { DEFAULT_CLASSIC_TUNING, type ClassicTuning } from '@/types';

// test/unit/visualizer/tuningDraft.test.ts
// The one draft of the lyric style window. None of this shows as an error when it is wrong: a
// slider would save to the wrong style, save twice, or the sample would go on showing a value that
// was never saved.

const NO_DRAFTS: TuningDrafts = {};
const classicMerge = getVisualizerTuning('classic')!.storage!.merge as (held: ClassicTuning, patch: Partial<ClassicTuning>) => ClassicTuning;

describe('what the window shows for a tuning', () => {
    it('is what is saved while nothing was changed', () => {
        expect(shownTuning(NO_DRAFTS, 'style:classic', DEFAULT_CLASSIC_TUNING)).toBe(DEFAULT_CLASSIC_TUNING);
    });

    it('is the change laid onto what is saved by the tuning\'s own merge', () => {
        const saved: ClassicTuning = { ...DEFAULT_CLASSIC_TUNING, wordSpacing: 0.4, breathingFloatMultiplier: 1.5 };
        const drafts = withChange(NO_DRAFTS, 'style:classic', saved, { wordSpacing: 1.7 }, classicMerge);
        expect(shownTuning(drafts, 'style:classic', saved)).toEqual({ ...saved, wordSpacing: 1.7, breathingFloatMultiplier: 1.5 });
        // What is shown is what a save of the change gives.
        expect(shownTuning(drafts, 'style:classic', saved)).toEqual(classicMerge(saved, { wordSpacing: 1.7 }));
    });

    it('adds up the changes made over the same saved tuning, and stays the same object between changes', () => {
        const saved: ClassicTuning = { ...DEFAULT_CLASSIC_TUNING, wordSpacing: 0.4, breathingFloatMultiplier: 1.5 };
        let drafts = withChange(NO_DRAFTS, 'style:classic', saved, { wordSpacing: 0.6 }, classicMerge);
        drafts = withChange(drafts, 'style:classic', saved, { wordSpacing: 0.8 }, classicMerge);
        drafts = withChange(drafts, 'style:classic', saved, { enableWordRotation: !saved.enableWordRotation }, classicMerge);
        const shown = shownTuning(drafts, 'style:classic', saved);
        expect(shown).toEqual({ ...saved, wordSpacing: 0.8, enableWordRotation: !saved.enableWordRotation });
        expect(shownTuning(drafts, 'style:classic', saved)).toBe(shown);
    });

    it('is what is saved again once another tuning is saved, and a new change starts from that one', () => {
        const saved: ClassicTuning = { ...DEFAULT_CLASSIC_TUNING, wordSpacing: 0.4, breathingFloatMultiplier: 1.5 };
        const drafts = withChange(NO_DRAFTS, 'style:classic', saved, { wordSpacing: 0.6 }, classicMerge);
        const savedNow: ClassicTuning = { ...saved, wordSpacing: 0.55 };
        expect(shownTuning(drafts, 'style:classic', savedNow)).toBe(savedNow);
        const next = withChange(drafts, 'style:classic', savedNow, { breathingFloatMultiplier: 1.0 }, classicMerge);
        expect(shownTuning(next, 'style:classic', savedNow)).toEqual({ ...savedNow, breathingFloatMultiplier: 1.0 });
    });

    it('keeps the drafts of two tunings apart, and drops one without the other', () => {
        const merge = (held: { value: number }, patch: Partial<{ value: number }>) => ({ ...held, ...patch });
        const one = { value: 1 };
        const two = { value: 2 };
        let drafts = withChange(NO_DRAFTS, 'style:one', one, { value: 10 }, merge);
        drafts = withChange(drafts, 'background:one', two, { value: 20 }, merge);
        expect(shownTuning(drafts, 'style:one', one)).toEqual({ value: 10 });
        expect(shownTuning(drafts, 'background:one', two)).toEqual({ value: 20 });
        drafts = withoutDraft(drafts, 'style:one');
        expect(shownTuning(drafts, 'style:one', one)).toBe(one);
        expect(shownTuning(drafts, 'background:one', two)).toEqual({ value: 20 });
        expect(withoutDraft(drafts, 'style:none')).toBe(drafts);
    });
});

describe('when a change is saved', () => {
    it('at once while no slider is held', () => {
        const gate = createSaveGate();
        const save = vi.fn();
        gate.save('opacity', save);
        expect(save).toHaveBeenCalledTimes(1);
        // A release with no hold before it saves nothing more.
        gate.release();
        expect(save).toHaveBeenCalledTimes(1);
    });

    it('once, on the release, with the value the slider ended on', () => {
        const gate = createSaveGate();
        const saved: number[] = [];
        gate.hold();
        expect(gate.isHeld()).toBe(true);
        [0.2, 0.4, 0.6].forEach(value => gate.save('opacity', () => saved.push(value)));
        expect(saved).toEqual([]);
        gate.release();
        expect(saved).toEqual([0.6]);
        expect(gate.isHeld()).toBe(false);
        // The release is told a second time (the pointer event, then the slider leaving the page).
        gate.release();
        expect(saved).toEqual([0.6]);
        // The next slider is pressed and let go without moving: the last drag's value is not saved again.
        gate.hold();
        gate.release();
        expect(saved).toEqual([0.6]);
    });

    it('切换到没有参数的Still后仍保存先前Classic滑杆', () => {
        const gate = createSaveGate();
        const save = vi.fn();
        const target = styleDraftTarget('classic', { classicTuning: DEFAULT_CLASSIC_TUNING, handleSetClassicTuning: save, handleResetClassicTuning: vi.fn() })!;
        gate.hold();
        gate.save(`${target.key}/wordSpacing`, () => target.save({ wordSpacing: 1.2 }));
        expect(styleDraftTarget('still', {})).toBeNull();
        expect(save).not.toHaveBeenCalled();
        gate.release();
        expect(save).toHaveBeenCalledExactlyOnceWith({ wordSpacing: 1.2 });
    });

    it('everything changed while a slider is held, each with its last value, in the order of its latest change', () => {
        const gate = createSaveGate();
        const saved: string[] = [];
        gate.hold();
        gate.save('style:classic/wordSpacing', () => saved.push('spacing 1.1'));
        gate.save('style:classic/enableWordRotation', () => saved.push('rotation off'));
        gate.save('fontScale', () => saved.push('font 1.3'));
        gate.save('style:classic/wordSpacing', () => saved.push('spacing 1.2'));
        gate.release();
        expect(saved).toEqual(['rotation off', 'font 1.3', 'spacing 1.2']);
    });

    it('a field changed alone after a change that set it with another: the value it ended on is the one stored', () => {
        const gate = createSaveGate();
        const stored: Record<string, unknown> = {};
        const save = (patch: object) => () => Object.assign(stored, patch);
        gate.hold();
        gate.save('style:classic/wordSpacing', save({ wordSpacing: 1.1 }));
        gate.save('style:classic/wordSpacing+enableWordRotation', save({ wordSpacing: 1.5, enableWordRotation: false }));
        gate.save('style:classic/wordSpacing', save({ wordSpacing: 1.2 }));
        gate.release();
        expect(stored).toEqual({ wordSpacing: 1.2, enableWordRotation: false });
    });

    it('a save that throws does not keep the others from being saved, and is thrown again after them', () => {
        const gate = createSaveGate();
        const saved: string[] = [];
        gate.hold();
        gate.save('style:classic/wordSpacing', () => {
            throw new Error('storage is full');
        });
        gate.save('fontScale', () => saved.push('font 1.3'));
        expect(() => gate.release()).toThrow('storage is full');
        expect(saved).toEqual(['font 1.3']);
        // Nothing of that release is left to be saved a second time.
        gate.hold();
        gate.release();
        expect(saved).toEqual(['font 1.3']);
    });

    it('nothing of a tuning that was reset while the slider was held, and the rest as before', () => {
        const gate = createSaveGate();
        const saved: string[] = [];
        gate.hold();
        gate.save('style:classic/wordSpacing', () => saved.push('classic spacing'));
        gate.save('style:classical/wordSpacing', () => saved.push('another style'));
        gate.save('fontScale', () => saved.push('font 1.3'));
        gate.forget('style:classic/');
        gate.release();
        expect(saved).toEqual(['another style', 'font 1.3']);
    });

    it('nothing where a held slider never moved', () => {
        const gate = createSaveGate();
        const earlier = vi.fn();
        gate.save('opacity', earlier);
        gate.hold();
        gate.release();
        // The press and the release saved nothing: what was saved before is not saved again.
        expect(earlier).toHaveBeenCalledTimes(1);
        expect(gate.isHeld()).toBe(false);
    });
});

describe('which tuning a style or a background brings to the window', () => {
    it('a style with a stored tuning: its saved tuning, its declared merge and the store\'s two actions', () => {
        const set = vi.fn();
        const reset = vi.fn();
        const target = styleDraftTarget('classic', { classicTuning: DEFAULT_CLASSIC_TUNING, handleSetClassicTuning: set, handleResetClassicTuning: reset })!;
        expect(target.key).toBe('style:classic');
        expect(target.saved).toBe(DEFAULT_CLASSIC_TUNING);
        expect(target.merge).toBe(getVisualizerTuning('classic')!.storage!.merge);
        target.save({ wordSpacing: 10 });
        target.reset();
        expect(set).toHaveBeenCalledWith({ wordSpacing: 10 });
        expect(reset).toHaveBeenCalledTimes(1);
    });

    it('none for a mod\'s style and for a style without settings: the window shows no tuning and saves nothing', () => {
        expect(styleDraftTarget('mod:someone:style', {})).toBeNull();
        expect(styleDraftTarget('still', {})).toBeNull();
    });

});
