import { isAndroidCar } from './nativeBridge';
import type { VisualizerBackgroundMode, VisualizerMode } from '../types';

// 仅为当前恢复的WebGL2效果探测一次真实上下文，避免旧车机先加载重依赖再由驱动报错。
const WEBGL2_LYRICS = new Set<VisualizerMode>(['diorama', 'hanabi', 'lumiere', 'machi', 'metaphor', 'nebbia', 'sonnet', 'tempera']);
const WEBGL2_BACKGROUNDS = new Set<VisualizerBackgroundMode>(['latent', 'nomand']);
let webGL2Supported: boolean | undefined;
let machiHdrSupported: boolean | undefined;

/** 按已选样式探测一次真实上下文；町景还要求半浮点HDR目标可渲染，所有探针资源立即归还。 */
const hasWebGL2 = (requireMachiHdr = false): boolean => {
    if (webGL2Supported === false) return false;
    if (requireMachiHdr ? machiHdrSupported !== undefined : webGL2Supported !== undefined) {
        return requireMachiHdr ? machiHdrSupported! : webGL2Supported!;
    }
    const canvas = document.createElement('canvas');
    let context: WebGL2RenderingContext | null = null;
    let texture: WebGLTexture | null = null;
    let framebuffer: WebGLFramebuffer | null = null;
    try {
        context = canvas.getContext('webgl2', { antialias: false, depth: false });
        webGL2Supported = Boolean(context && !context.isContextLost());
        if (requireMachiHdr) {
            // 町景low也会创建RGBA16F后处理目标；只有WebGL2不足以保证它能画出第一帧。
            machiHdrSupported = false;
            if (webGL2Supported && context?.getExtension('EXT_color_buffer_float')) {
                texture = context.createTexture();
                framebuffer = context.createFramebuffer();
                if (texture && framebuffer) {
                    context.bindTexture(context.TEXTURE_2D, texture);
                    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MIN_FILTER, context.NEAREST);
                    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MAG_FILTER, context.NEAREST);
                    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_S, context.CLAMP_TO_EDGE);
                    context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_T, context.CLAMP_TO_EDGE);
                    context.texImage2D(context.TEXTURE_2D, 0, context.RGBA16F, 1, 1, 0, context.RGBA, context.HALF_FLOAT, null);
                    context.bindFramebuffer(context.FRAMEBUFFER, framebuffer);
                    context.framebufferTexture2D(context.FRAMEBUFFER, context.COLOR_ATTACHMENT0, context.TEXTURE_2D, texture, 0);
                    machiHdrSupported = context.checkFramebufferStatus(context.FRAMEBUFFER) === context.FRAMEBUFFER_COMPLETE;
                }
            }
        }
    } catch (error) {
        // HDR失败不否定已经确认的WebGL2，雾笺等自带降级路径的样式仍可运行。
        webGL2Supported ??= false;
        if (requireMachiHdr) machiHdrSupported = false;
        console.warn('[AndroidVisualizer] GPU效果能力探测失败', { requireMachiHdr }, error);
    } finally {
        if (context && (texture || framebuffer)) {
            context.bindFramebuffer(context.FRAMEBUFFER, null);
            context.bindTexture(context.TEXTURE_2D, null);
            if (framebuffer) context.deleteFramebuffer(framebuffer);
            if (texture) context.deleteTexture(texture);
        }
        context?.getExtension('WEBGL_lose_context')?.loseContext();
        canvas.width = 0;
        canvas.height = 0;
    }
    console.info('[AndroidVisualizer] 已确认GPU效果能力', { webGL2: webGL2Supported, machiHdr: machiHdrSupported });
    return requireMachiHdr ? Boolean(machiHdrSupported) : Boolean(webGL2Supported);
};

/** DOM／Canvas2D样式继续运行；缺WebGL2或町景HDR目标不可用时，在加载运行时前回退Classic。 */
export const isAndroidVisualizerUnavailable = (mode: VisualizerMode): boolean => isAndroidCar() && WEBGL2_LYRICS.has(mode) && !hasWebGL2(mode === 'machi');

/** Paper背景需要WebGL2；封面、网页、Canvas2D与WebGL1背景沿用原实现。 */
export const isAndroidBackgroundUnavailable = (mode: VisualizerBackgroundMode): boolean => isAndroidCar() && WEBGL2_BACKGROUNDS.has(mode) && !hasWebGL2();
