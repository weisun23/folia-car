// @vitest-environment jsdom
import type { CanvasSource, Texture } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCollageTextureCache } from '../../../../src/components/visualizer/hanabi/collage/collagePainters';
import { loadLucideIcons } from '../../../../src/services/lucideIconResolver';
import type { PixiModule } from '../../../../src/components/visualizer/hanabi/types';

// jsdom 没有 Canvas；记录旧 Canvas/Path2D 支持的路径指令，保留真实的纹理缓存和销毁流程。
class LegacyPath {
    commands: Array<[string, ...number[]]> = [];
    moveTo(...args: number[]) { this.commands.push(['moveTo', ...args]); }
    lineTo(...args: number[]) { this.commands.push(['lineTo', ...args]); }
    arcTo(...args: number[]) { this.commands.push(['arcTo', ...args]); }
    closePath() { this.commands.push(['closePath']); }
    addPath() {}
}

class LegacyContext extends LegacyPath {
    fills: Array<{ operation: string; commands: Array<[string, ...number[]]> }> = [];
    strokes: LegacyPath[] = [];
    globalCompositeOperation = 'source-over';
    beginPath() { this.commands = []; }
    fill() { this.fills.push({ operation: this.globalCompositeOperation, commands: [...this.commands] }); }
    stroke(path?: LegacyPath) { if (path) this.strokes.push(path); }
    save() {}
    restore() { this.globalCompositeOperation = 'source-over'; }
    setTransform() {}
    translate() {}
    scale() {}
    measureText(text: string) { return { width: text.length * 12 }; }
    fillText() {}
    fillRect() {}
    drawImage() {}
    getImageData() { return { data: [0, 0, 0, 255] }; }
    arc() {}
    clip() {}
    ellipse() {}
    bezierCurveTo(...args: number[]) { this.commands.push(['bezierCurveTo', ...args]); }
    quadraticCurveTo(...args: number[]) { this.commands.push(['quadraticCurveTo', ...args]); }
}

const contexts = new Map<HTMLCanvasElement, LegacyContext>();
let pixi: PixiModule;
beforeEach(async () => {
    vi.stubGlobal('Path2D', LegacyPath);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
        if (!contexts.has(this)) contexts.set(this, new LegacyContext());
        return contexts.get(this) as unknown as CanvasRenderingContext2D;
    } as unknown as typeof HTMLCanvasElement.prototype.getContext);
    pixi = await import('pixi.js');
});
afterEach(() => { contexts.clear(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const contextOf = (texture: Texture) => contexts.get((texture.source as CanvasSource).resource as HTMLCanvasElement)!;

describe('Hanabi 旧 Canvas 圆角路径', () => {
    it('气泡和胶囊标签保留四段圆角、缓存和纹理释放', () => {
        const cache = createCollageTextureCache(pixi, 1, 'sans-serif');
        const sticker = cache.sticker('bubble', 0xffaacc, null);
        const label = cache.label('标签', 0xffaacc, 20);
        expect(contextOf(sticker).fills[0]!.commands.filter(([kind]) => kind === 'arcTo')).toHaveLength(4);
        const capsule = contextOf(label).fills[0]!.commands;
        expect(capsule[0]).toEqual(['moveTo', 20, 3]);
        expect(capsule.filter(([kind]) => kind === 'arcTo')).toHaveLength(4);
        expect(cache.label('标签', 0xffaacc, 20)).toBe(label);
        cache.destroy();
        expect(sticker.destroyed).toBe(true);
        expect(label.destroyed).toBe(true);
    });

    it('胶片的 24 个镂空齿孔与 6 个画面及高光仍使用闭合圆角', () => {
        const cache = createCollageTextureCache(pixi, 1, 'sans-serif');
        const context = contextOf(cache.strip('film', 0xffaacc, 40));
        expect(context.fills).toHaveLength(33);
        expect(context.fills.filter(fill => fill.operation === 'destination-out')).toHaveLength(24);
        const roundedFills = context.fills.filter(fill => fill.commands.some(([kind]) => kind === 'arcTo'));
        expect(roundedFills).toHaveLength(30);
        for (const fill of roundedFills) {
            expect(fill.commands.filter(([kind]) => kind === 'arcTo')).toHaveLength(4);
            expect(fill.commands.at(-1)).toEqual(['closePath']);
        }
        cache.destroy();
    });

    it('lucide 方框图标在 Path2D 缺少 roundRect 时仍有圆角及三层描边', async () => {
        await loadLucideIcons(['Square']);
        const cache = createCollageTextureCache(pixi, 1, 'sans-serif');
        const context = contextOf(cache.icon('Square', 0xffaacc, 48));
        expect(context.strokes).toHaveLength(3);
        const path = context.strokes[0]!;
        expect(path.commands[0]).toEqual(['moveTo', 5, 3]);
        expect(path.commands.filter(([kind]) => kind === 'arcTo')).toHaveLength(4);
        expect(path.commands.at(-1)).toEqual(['closePath']);
        cache.destroy();
    });
});
