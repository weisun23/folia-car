// Android 产物将 worker 独立打包成经典脚本，旧内核不能接收 module 类型的构造参数。
export function installClassicWorkers(): void {
    if (typeof Worker === 'undefined') return;
    const PlatformWorker = Worker;
    class AndroidWorker extends PlatformWorker {
        constructor(url: string | URL, options?: WorkerOptions) {
            super(url, options?.type === 'module' ? { ...options, type: 'classic' } : options);
        }
    }
    Object.defineProperty(globalThis, 'Worker', { configurable: true, writable: true, value: AndroidWorker });
}
