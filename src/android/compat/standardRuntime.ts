import 'core-js/stable';
import './animationRuntime';

// Android 旧内核缺失的标准能力必须先于业务模块初始化；不改变 Web／Electron 的入口。
if (typeof crypto !== 'undefined' && typeof crypto.randomUUID !== 'function') {
    Object.defineProperty(crypto, 'randomUUID', { configurable: true, value: () => {
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        bytes[6] = (bytes[6] & 15) | 64;
        bytes[8] = (bytes[8] & 63) | 128;
        const hex = Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
        return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    } });
}

if (typeof AbortSignal !== 'undefined') {
    if (!('reason' in AbortSignal.prototype)) {
        const abort = AbortController.prototype.abort;
        AbortController.prototype.abort = function (reason?: unknown) {
            if (!this.signal.aborted) Object.defineProperty(this.signal, 'reason', { configurable: true, value: reason ?? new DOMException('Aborted', 'AbortError') });
            abort.call(this);
        };
    }
    if (typeof AbortSignal.prototype.throwIfAborted !== 'function') {
        AbortSignal.prototype.throwIfAborted = function () { if (this.aborted) throw this.reason; };
    }
    if (typeof AbortSignal.timeout !== 'function') {
        AbortSignal.timeout = milliseconds => {
            const controller = new AbortController();
            setTimeout(() => controller.abort(new DOMException('Timed out', 'TimeoutError')), milliseconds);
            return controller.signal;
        };
    }
    if (typeof AbortSignal.any !== 'function') {
        AbortSignal.any = signals => {
            const controller = new AbortController();
            const subscriptions: Array<() => void> = [];
            for (const signal of signals) {
                if (signal.aborted) { controller.abort(signal.reason); break; }
                const abort = () => controller.abort(signal.reason);
                signal.addEventListener('abort', abort, { once: true });
                subscriptions.push(() => signal.removeEventListener('abort', abort));
            }
            const clear = () => subscriptions.forEach(unsubscribe => unsubscribe());
            if (controller.signal.aborted) clear(); else controller.signal.addEventListener('abort', clear, { once: true });
            return controller.signal;
        };
    }
}

if (typeof Blob !== 'undefined') {
    if (typeof Blob.prototype.arrayBuffer !== 'function') Blob.prototype.arrayBuffer = function () { return new Response(this).arrayBuffer(); };
    if (typeof Blob.prototype.text !== 'function') Blob.prototype.text = function () { return new Response(this).text(); };
    if (typeof Blob.prototype.stream !== 'function') Blob.prototype.stream = function () { return new Response(this).body!; };
}
