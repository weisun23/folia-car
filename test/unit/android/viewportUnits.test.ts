import { describe, expect, it } from 'vitest';
import postcss from 'postcss';
import { androidViewportUnits } from '../../../dev/android/compatibility.mjs';

// 旧内核把含变量的新视口单位延迟判为无效，不能只在前面加一个会被覆盖的 fallback。
describe('Android 固定容器的旧视口单位', () => {
    it('转换声明中的尺寸，保留图片地址和文字内容', async () => {
        const result = await postcss([androidViewportUnits()]).process('.dialog{max-height:calc(100dvh - var(--inset));width:50svw;background:url("100dvh.png");content:"100dvh"}', { from: undefined });
        expect(result.css).toContain('calc(100vh - var(--inset))');
        expect(result.css).toContain('width:50vw');
        expect(result.css).toContain('url("100dvh.png")');
        expect(result.css).toContain('content:"100dvh"');
    });
});
