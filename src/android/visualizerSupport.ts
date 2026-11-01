import { isAndroidCar } from './nativeBridge';
import type { VisualizerBackgroundMode, VisualizerMode } from '../types';

// 仅为当前恢复的WebGL2效果探测一次真实上下文，避免旧车机先加载重依赖再由驱动报错。
const WEBGL2_LYRICS = new Set<VisualizerMode>(['diorama', 'hanabi', 'lumiere', 'sonnet', 'tempera']);
const WEBGL2_BACKGROUNDS = new Set<VisualizerBackgroundMode>(['latent', 'nomand']);
let webGL2Supported: boolean | undefined;

/** 首次需要GPU效果时探测；立即归还探针资源，结果仅保留在当前页面会话。 */
const hasWebGL2 = (): boolean => {
    if (webGL2Supported !== undefined) return webGL2Supported;
    const canvas = document.createElement('canvas');
    let context: WebGL2RenderingContext | null = null;
    try {
        context = canvas.getContext('webgl2', { antialias: false, depth: false });
        webGL2Supported = Boolean(context && !context.isContextLost());
    } catch (error) {
        webGL2Supported = false;
        console.warn('[AndroidVisualizer] WebGL2能力探测失败', error);
    } finally {
        context?.getExtension('WEBGL_lose_context')?.loseContext();
        canvas.width = 0;
        canvas.height = 0;
    }
    console.info('[AndroidVisualizer] 已确认GPU效果能力', { webGL2: webGL2Supported });
    return webGL2Supported;
};

/** DOM／Canvas2D样式继续运行，只有确需WebGL2的已选样式进入显式轻量回退。 */
export const isAndroidVisualizerUnavailable = (mode: VisualizerMode): boolean => isAndroidCar() && WEBGL2_LYRICS.has(mode) && !hasWebGL2();

/** Paper背景需要WebGL2；封面、网页、Canvas2D与WebGL1背景沿用原实现。 */
export const isAndroidBackgroundUnavailable = (mode: VisualizerBackgroundMode): boolean => isAndroidCar() && WEBGL2_BACKGROUNDS.has(mode) && !hasWebGL2();
