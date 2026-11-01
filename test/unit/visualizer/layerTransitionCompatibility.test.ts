// @vitest-environment jsdom
import React, { act, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLayerAnimation, type ShownLayer } from '@/components/visualizer/styleTransition/layerTransition';
import softFocus from '@/components/visualizer/styleTransition/softFocus';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Played = { frames: Keyframe[]; options: KeyframeAnimationOptions; animation: Animation };
const played: Played[] = [];
const onLeft = vi.fn();
let root: Root | undefined;
let element: HTMLDivElement | undefined;

/** 严格复现 WebView 74：每个动画属性必须同时提供显式首尾关键帧。 */
beforeEach(() => {
    HTMLElement.prototype.animate = function (this: HTMLElement, input: Keyframe[] | PropertyIndexedKeyframes | null, options?: number | KeyframeAnimationOptions) {
        const frames = input as Keyframe[];
        const properties = (frame: Keyframe) => Object.keys(frame).filter(key => !['offset', 'easing', 'composite'].includes(key)).sort();
        if (!Array.isArray(frames) || frames.length < 2 || frames[0].offset !== 0 || frames.at(-1)?.offset !== 1 || JSON.stringify(properties(frames[0])) !== JSON.stringify(properties(frames.at(-1)!))) {
            throw new DOMException('Partial keyframes are not supported.', 'NotSupportedError');
        }
        const target = this;
        // 旧内核没有 commitStyles；cancel 会移除尚在入场中的动画外观。
        const animation = {
            playState: 'running', finished: new Promise(() => {}), onfinish: null,
            cancel: vi.fn(() => { target.style.opacity = '1'; target.style.filter = 'none'; target.style.transform = 'none'; }),
            pause: vi.fn(), play: vi.fn(),
        } as unknown as Animation;
        played.push({ frames, options: options as KeyframeAnimationOptions, animation });
        return animation;
    };
});

afterEach(() => {
    act(() => root?.unmount());
    root = undefined;
    element = undefined;
    played.length = 0;
    onLeft.mockClear();
    vi.restoreAllMocks();
    delete (HTMLElement.prototype as { animate?: unknown }).animate;
    document.body.replaceChildren();
});

const Layer = ({ leaving = false, comesIn = true, waits = false }: { leaving?: boolean; comesIn?: boolean; waits?: boolean }) => {
    const ref = useRef<HTMLDivElement>(null);
    const layer: ShownLayer<string> = { key: 7, value: 'classic', comesIn, leaving, waits };
    useLayerAnimation(ref, layer, softFocus, onLeft);
    return React.createElement('div', { ref, style: { opacity: 1, filter: 'none', transform: 'none' } });
};

const show = (leaving = false, comesIn = true, waits = false) => {
    if (!root) {
        const host = document.body.appendChild(document.createElement('div'));
        root = createRoot(host);
    }
    act(() => root!.render(React.createElement(Layer, { leaving, comesIn, waits })));
    element = document.body.querySelector('div > div') as HTMLDivElement;
};

describe('旧 WebView 完整转场关键帧', () => {
    it('首帧在暂停尚未提交时就绪，仍恢复 pending 入场动画', () => {
        show(false, true, true);
        const animation = played[0].animation;
        // WebView 74 实测：pause 后短时间仍报告 pending，首帧可在这期间就绪。
        Object.defineProperty(animation, 'playState', { value: 'pending', configurable: true });
        vi.mocked(animation.play).mockClear();
        show(false, true, false);
        expect(animation.pause).toHaveBeenCalledTimes(1);
        expect(animation.play).toHaveBeenCalledTimes(1);
    });

    it('入场从指定效果到元素原外观，保留时长与 backwards 填充', () => {
        expect(() => show()).not.toThrow();
        expect(played[0].frames).toEqual([
            { ...softFocus.enter.from, offset: 0 },
            { opacity: '1', filter: 'none', transform: 'none', offset: 1 },
        ]);
        expect(played[0].options).toEqual({ delay: 80, duration: 520, easing: softFocus.enter.easing, fill: 'backwards' });
    });

    it('离场从当前外观到指定效果，继续通知原图层卸载', () => {
        expect(() => show(true, false)).not.toThrow();
        expect(played[0].frames).toEqual([
            { opacity: '1', filter: 'none', transform: 'none', offset: 0 },
            { ...softFocus.leave.to, offset: 1 },
        ]);
        expect(played[0].options).toMatchObject({ duration: 360, easing: softFocus.leave.easing, fill: 'forwards' });
        played[0].animation.onfinish?.call(played[0].animation, new Event('finish') as AnimationPlaybackEvent);
        expect(onLeft).toHaveBeenCalledWith(7);
    });

    it('打断入场时在取消动画前读取外观，旧内核不支持 commitStyles 也不闪回', () => {
        show();
        element!.style.opacity = '0.42';
        element!.style.filter = 'blur(4px)';
        element!.style.transform = 'scale(1.01)';
        show(true);
        expect(played[0].animation.cancel).toHaveBeenCalledTimes(1);
        expect(played[1].frames[0]).toEqual({ opacity: '0.42', filter: 'blur(4px)', transform: 'scale(1.01)', offset: 0 });
        expect(played[1].frames[1]).toEqual({ ...softFocus.leave.to, offset: 1 });
    });
});
