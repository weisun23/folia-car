import './compat/standardRuntime';
import { installClassicWorkers } from './compat/classicWorkers';

// 分词能力和标准库必须先就绪，官方入口的静态依赖中已有顶层 Segmenter 实例。
installClassicWorkers();
void (async () => {
    if (typeof Intl.Segmenter !== 'function') await import('@formatjs/intl-segmenter/polyfill.js');
    await import('../index');
})().catch(error => console.error('[AndroidBootstrap] 兼容入口初始化失败', error));
