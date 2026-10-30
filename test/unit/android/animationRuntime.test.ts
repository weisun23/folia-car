import { afterEach, describe, expect, it, vi } from 'vitest';

// 旧 WebView 有 WAAPI 动画，但缺少 finished Promise；保留真实的结束与取消语义。
class LegacyAnimation extends EventTarget {
    playState = 'running';
    finish() { this.playState = 'finished'; setTimeout(() => this.dispatchEvent(new Event('finish')), 0); }
    cancel() { this.playState = 'idle'; setTimeout(() => this.dispatchEvent(new Event('cancel')), 0); }
    play() { this.playState = 'running'; }
    completeNaturally() { this.playState = 'finished'; this.dispatchEvent(new Event('finish')); }
}

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

describe('Android Animation.finished 兼容', () => {
    const load = async () => {
        class Animation extends LegacyAnimation {}
        vi.stubGlobal('Animation', Animation);
        await import('../../../src/android/compat/animationRuntime');
        return new Animation() as LegacyAnimation & { readonly finished: Promise<LegacyAnimation> };
    };

    it('同一次播放返回同一个 Promise，并在真实 finish 时完成', async () => {
        const animation = await load();
        const finished = animation.finished;
        expect(finished).toBeInstanceOf(Promise);
        expect(animation.finished).toBe(finished);
        animation.finish();
        await expect(finished).resolves.toBe(animation);
        expect(animation.finished).toBe(finished);
    });

    it('取消会拒绝已有 Promise，随后重播返回新的 Promise', async () => {
        const animation = await load();
        const finished = animation.finished;
        const rejected = expect(finished).rejects.toMatchObject({ name: 'AbortError' });
        animation.cancel();
        await rejected;
        animation.play();
        expect(animation.finished).not.toBe(finished);
        const replay = animation.finished;
        animation.finish();
        await expect(replay).resolves.toBe(animation);
    });

    it('已经完成后首次读取立即完成；完成后重播创建新 Promise', async () => {
        const animation = await load();
        animation.finish();
        const completed = animation.finished;
        await expect(completed).resolves.toBe(animation);
        animation.play();
        expect(animation.finished).not.toBe(completed);
        animation.finish();
        await expect(animation.finished).resolves.toBe(animation);
    });

    it.each(['cancel', 'finish'] as const)('%s 后立即重播时，旧异步事件不能结算新播放', async method => {
        const animation = await load();
        const previous = animation.finished;
        const previousResult = previous.catch(error => error.name);
        animation[method]();
        animation.play();
        const replay = animation.finished;
        expect(replay).not.toBe(previous);
        let settled = false;
        replay.then(() => { settled = true; }, () => { settled = true; });
        await new Promise(resolve => setTimeout(resolve, 5));
        expect(settled).toBe(false);
        animation.completeNaturally();
        await expect(replay).resolves.toBe(animation);
        await expect(previousResult).resolves.toBe(method === 'cancel' ? 'AbortError' : animation);
    });

    it('保留现代内核已有的实现', async () => {
        const sentinel = Promise.resolve('native');
        class ModernAnimation { get finished() { return sentinel; } }
        vi.stubGlobal('Animation', ModernAnimation);
        await import('../../../src/android/compat/animationRuntime');
        expect(new ModernAnimation().finished).toBe(sentinel);
    });

    it('旧内核不暴露全局 Animation 时仍为真实动画实例补齐能力', async () => {
        class HiddenAnimation extends LegacyAnimation {}
        const probe = new HiddenAnimation();
        class Element { animate() { return probe; } }
        vi.stubGlobal('Animation', undefined);
        vi.stubGlobal('Element', Element);
        vi.stubGlobal('document', { createElement: () => new Element() });
        await import('../../../src/android/compat/animationRuntime');
        const animation = new HiddenAnimation() as LegacyAnimation & { finished: Promise<LegacyAnimation> };
        expect(probe.playState).toBe('idle');
        const finished = animation.finished;
        expect(finished).toBeInstanceOf(Promise);
        animation.finish();
        await expect(finished).resolves.toBe(animation);
    });
});
