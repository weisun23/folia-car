import type { IconNode } from 'lucide-react';

// src/components/visualizer/lucidePath2d.ts
// lucide 图标的 IconNode → Canvas 的 Path2D（24×24 viewBox 里），花火的拼贴贴纸和雨町的招牌都用它画主题图标。
// 图标要先经 services/lucideIconResolver 的 loadLucideIcons 加载，再用 resolveLucideIconNode 同步取到节点。

/** 用旧版 Canvas/Path2D 已有的圆弧画圆角矩形，避免依赖较新的 roundRect。 */
export const roundedMachiPath = (path: CanvasRenderingContext2D | Path2D, x: number, y: number, width: number, height: number, radius: number) => {
    const r = Math.max(0, Math.min(radius, width / 2, height / 2));
    path.moveTo(x + r, y);
    path.arcTo(x + width, y, x + width, y + height, r);
    path.arcTo(x + width, y + height, x, y + height, r);
    path.arcTo(x, y + height, x, y, r);
    path.arcTo(x, y, x + width, y, r);
    path.closePath();
};

/** lucide 的 IconNode → 一条 Path2D；不认识的标签跳过，带子节点的（g）递归。 */
export const lucideIconPath2d = (node: IconNode, into = new Path2D()) => {
    node.forEach(entry => {
        const [tag, attrs, children] = entry as unknown as [string, Record<string, unknown>, unknown?];
        const n = (key: string, fallback = 0) => {
            const value = Number.parseFloat(String(attrs[key] ?? ''));
            return Number.isFinite(value) ? value : fallback;
        };
        if (tag === 'path' && typeof attrs.d === 'string') into.addPath(new Path2D(attrs.d));
        else if (tag === 'circle') {
            into.moveTo(n('cx') + n('r'), n('cy'));
            into.arc(n('cx'), n('cy'), n('r'), 0, Math.PI * 2);
        } else if (tag === 'ellipse') {
            into.moveTo(n('cx') + n('rx'), n('cy'));
            into.ellipse(n('cx'), n('cy'), n('rx'), n('ry'), 0, 0, Math.PI * 2);
        } else if (tag === 'rect') {
            roundedMachiPath(into, n('x'), n('y'), n('width'), n('height'), n('rx', n('ry')));
        } else if (tag === 'line') {
            into.moveTo(n('x1'), n('y1'));
            into.lineTo(n('x2'), n('y2'));
        } else if (tag === 'polyline' || tag === 'polygon') {
            const numbers = String(attrs.points ?? '').trim().split(/[\s,]+/).map(Number).filter(Number.isFinite);
            for (let i = 0; i + 1 < numbers.length; i += 2) {
                if (i === 0) into.moveTo(numbers[i]!, numbers[i + 1]!);
                else into.lineTo(numbers[i]!, numbers[i + 1]!);
            }
            if (tag === 'polygon') into.closePath();
        }
        if (Array.isArray(children)) lucideIconPath2d(children as IconNode, into);
    });
    return into;
};
