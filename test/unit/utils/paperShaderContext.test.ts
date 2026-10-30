import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PaperShaderElement } from '@paper-design/shaders';
import { canUsePaperShaders, createPaperShaderReleaseRef, PAPER_SHADER_CONTEXT_ATTRIBUTES } from '@/utils/paperShaderContext';

// test/unit/utils/paperShaderContext.test.ts
// The latent background's paper shaders must give their WebGL context back when they unmount,
// but only once the canvas has left the document (a StrictMode simulated detach keeps it).

const fakeShaderElement = (isConnected: boolean) => {
    const loseContext = vi.fn();
    const gl = { isContextLost: () => false, getExtension: (name: string) => (name === 'WEBGL_lose_context' ? { loseContext } : null) };
    const canvas = { isConnected, getContext: vi.fn(() => gl) };
    const element = { paperShaderMount: { canvasElement: canvas } } as unknown as PaperShaderElement;
    return { element, canvas, loseContext };
};

const flushMicrotasks = () => new Promise<void>(resolve => queueMicrotask(resolve));

afterEach(() => vi.unstubAllGlobals());

describe('canUsePaperShaders', () => {
    it('没有文档时不宣称支持 WebGL2', () => {
        expect(canUsePaperShaders()).toBe(false);
    });

    it('仅支持 WebGL1 或只暴露接口名时不能构建 Paper shader', () => {
        const getContext = vi.fn((name: string) => name === 'webgl' ? {} : null);
        vi.stubGlobal('WebGL2RenderingContext', class {});
        vi.stubGlobal('document', { createElement: () => ({ getContext }) });
        expect(canUsePaperShaders()).toBe(false);
        expect(getContext).toHaveBeenCalledExactlyOnceWith('webgl2', PAPER_SHADER_CONTEXT_ATTRIBUTES);
    });

    it('上下文申请被浏览器拒绝时回退静态背景', () => {
        vi.stubGlobal('document', { createElement: () => ({ getContext: () => { throw new Error('GPU disabled'); } }) });
        expect(canUsePaperShaders()).toBe(false);
    });

    it('已经丢失的 WebGL2 上下文不能作为可用能力', () => {
        const loseContext = vi.fn();
        vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({
            isContextLost: () => true, getExtension: () => ({ loseContext }),
        }) }) });
        expect(canUsePaperShaders()).toBe(false);
        expect(loseContext).toHaveBeenCalledOnce();
    });
});

describe('createPaperShaderReleaseRef', () => {
    it('tracks the element and loses the context once the canvas has left the document', async () => {
        const target: { current: PaperShaderElement | null } = { current: null };
        const { element, canvas, loseContext } = fakeShaderElement(false);
        const cleanup = createPaperShaderReleaseRef(target)(element);
        expect(target.current).toBe(element);
        cleanup?.();
        expect(target.current).toBeNull();
        expect(canvas.getContext).toHaveBeenCalledWith('webgl2');
        await flushMicrotasks();
        expect(loseContext).toHaveBeenCalledTimes(1);
    });

    it('keeps the context while the canvas is still in the document', async () => {
        const { element, loseContext } = fakeShaderElement(true);
        createPaperShaderReleaseRef({ current: null })(element)?.();
        await flushMicrotasks();
        expect(loseContext).not.toHaveBeenCalled();
    });

    it('does nothing when the shader mount was never created', async () => {
        const element = {} as PaperShaderElement;
        expect(() => createPaperShaderReleaseRef({ current: null })(element)?.()).not.toThrow();
        await flushMicrotasks();
    });

    it('asks for a context without MSAA or depth', () => {
        expect(PAPER_SHADER_CONTEXT_ATTRIBUTES).toEqual({ antialias: false, depth: false });
    });
});
