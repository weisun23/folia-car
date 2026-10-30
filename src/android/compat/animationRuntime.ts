// Android 旧 WebView 的 WAAPI 缺少 finished；依据真实事件结算，不用定时器伪造动画完成。
const animationPrototype = (() => {
    if (typeof Animation !== 'undefined') return Animation.prototype;
    // Chrome 74 有 Element.animate，但没有全局 Animation 构造器；从未挂载的探针取得真实原型。
    if (typeof document === 'undefined' || typeof Element === 'undefined' || typeof Element.prototype.animate !== 'function') return null;
    const probe = document.createElement('span').animate([], 0);
    const prototype = Object.getPrototypeOf(probe) as Animation;
    probe.cancel();
    return prototype;
})();

if (animationPrototype && !Reflect.has(animationPrototype, 'finished')) {
    const pending = new WeakMap<Animation, { promise: Promise<Animation>; settled: boolean; finish: () => void; cancel: () => void }>();
    Object.defineProperty(animationPrototype, 'finished', { configurable: true, get(this: Animation) {
        const previous = pending.get(this);
        if (previous && (!previous.settled || this.playState === 'finished')) return previous.promise;
        let resolve!: (animation: Animation) => void;
        let reject!: (reason: DOMException) => void;
        const record = { promise: new Promise<Animation>((done, failed) => { resolve = done; reject = failed; }), settled: false, finish: () => {}, cancel: () => {} };
        const clear = () => { this.removeEventListener('finish', finish); this.removeEventListener('cancel', cancel); };
        record.finish = () => { if (!record.settled) { record.settled = true; clear(); resolve(this); } };
        record.cancel = () => { if (!record.settled) { record.settled = true; clear(); reject(new DOMException('Animation cancelled', 'AbortError')); } };
        // 事件异步派发；重播后迟到的旧事件不能完成或取消新播放的 Promise。
        const finish = () => { if (this.playState === 'finished') record.finish(); };
        const cancel = () => { if (this.playState === 'idle') record.cancel(); };
        pending.set(this, record);
        if (this.playState === 'finished') finish();
        else { this.addEventListener('finish', finish); this.addEventListener('cancel', cancel); }
        return record.promise;
    } });
    const cancel = animationPrototype.cancel;
    animationPrototype.cancel = function () {
        if (this.playState === 'finished') pending.get(this)?.finish();
        cancel.call(this);
        pending.get(this)?.cancel();
    };
    const finish = animationPrototype.finish;
    animationPrototype.finish = function () { finish.call(this); if (this.playState === 'finished') pending.get(this)?.finish(); };
    const play = animationPrototype.play;
    animationPrototype.play = function () { if (this.playState === 'finished') pending.get(this)?.finish(); play.call(this); };
    const reverse = animationPrototype.reverse;
    if (typeof reverse === 'function') animationPrototype.reverse = function () {
        if (this.playState === 'finished') pending.get(this)?.finish();
        reverse.call(this);
    };
}
