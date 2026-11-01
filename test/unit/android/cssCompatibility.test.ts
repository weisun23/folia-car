import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import postcss from 'postcss';
import { buildAppStyle } from '../../../src/components/app/presentation/buildAppStyle';
import { DEFAULT_THEME } from '../../../src/services/baseThemes';

// 验证最终 Android 样式链路：旧核 fallback 不被变量的延迟无效值覆盖，独立变换可以跨类组合。
const compile = async (css: string, android = true) => {
    vi.stubEnv('FOLIA_ANDROID', String(android));
    vi.resetModules();
    const { default: config } = await import('../../../postcss.config.js');
    return postcss(config.plugins).process(css, { from: undefined });
};
afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

const playerTailwind = '@import "tailwindcss" source(none); @source inline("-translate-x-1/2 scale-90 w-full max-w-[min(32rem,100vw)] md:max-w-[min(32rem,calc(100vw-120px))]");';

describe('Android 最终 CSS 兼容输出', () => {
    it('手机首页页签与搜索在独立全宽行，胶囊从首项横滚且不沿用等分列', async () => {
        const result = await compile(`@import "tailwindcss" source(none); @source inline("flex flex-1 justify-center"); ${readFileSync('src/android/car.css', 'utf8')}`);
        const phone: postcss.Declaration[] = [];
        result.root.walkDecls(declaration => {
            if (declaration.parent?.type !== 'rule') return;
            const media = declaration.parent.parent;
            if (media?.type === 'atrule' && media.name === 'media' && /max-width:\s*599px/.test(media.params)) phone.push(declaration);
        });
        for (const marker of ['[data-car-home-tabs]', '[data-car-home-search]']) {
            const declarations = phone.filter(declaration => declaration.parent?.type === 'rule' && declaration.parent.selector.includes(marker));
            expect(declarations.some(declaration => declaration.prop === 'width' && declaration.value === '100%' && declaration.important)).toBe(true);
            expect(declarations.some(declaration => declaration.prop === 'flex' && declaration.value === 'none' && declaration.important)).toBe(true);
            expect(declarations.some(declaration => declaration.prop === 'justify-content' && declaration.value === 'flex-start' && declaration.important)).toBe(true);
        }
        expect(phone.some(declaration => declaration.prop === 'overflow-x' && declaration.value === 'auto' && declaration.important)).toBe(true);
    });

    it('车机平板分栏在Android降层后仍优先于flex和宽度工具类，手机不受此断点影响', async () => {
        const carCss = readFileSync('src/android/car.css', 'utf8');
        const result = await compile(`@import "tailwindcss" source(none); @source inline("flex w-full"); ${carCss}`);
        const flex: postcss.Declaration[] = [];
        const tablet: postcss.Declaration[] = [];
        const limits: postcss.Declaration[] = [];
        result.root.walkDecls(declaration => {
            const rule = declaration.parent;
            if (rule?.type !== 'rule') return;
            if (rule.selector.startsWith('.flex') && declaration.prop === 'display') flex.push(declaration);
            if (!rule.selector.includes('[data-car-settings-window]')) return;
            if (rule.parent?.type !== 'atrule') { limits.push(declaration); return; }
            if (rule.parent.name === 'media' && /min-width:\s*600px/.test(rule.parent.params)) tablet.push(declaration);
        });
        // 降层工具类加入四个ID权重；车机专属规则必须用important跨过它们，而不是只依赖加载顺序。
        expect(flex.some(declaration => declaration.parent?.toString().includes(':not(#'))).toBe(true);
        for (const property of ['display', 'width', 'grid-template-columns', 'grid-template-rows']) {
            const declaration = tablet.find(declaration => declaration.prop === property);
            expect(declaration, `缺少平板布局声明：${property}`).toBeDefined();
            expect(Boolean(declaration?.important), `平板布局被降层工具类覆盖：${property}`).toBe(true);
        }
        // 固定宽度生效后仍受导航预留后的容器限制，不能被后置通用dialog视口约束放宽。
        for (const property of ['max-width', 'max-height']) {
            const declaration = limits.find(declaration => declaration.prop === property);
            expect(declaration?.value).toBe('100%');
            expect(Boolean(declaration?.important)).toBe(true);
        }
    });

    it('Android设置铺满导航外内容区，隐藏但不卸载的首页停止可见绘制', async () => {
        const result = await compile(`@import "tailwindcss" source(none); @source inline("flex h-[90vh] w-full rounded-2xl px-4 py-8"); ${readFileSync('src/android/car.css', 'utf8')}`);
        const values = (selector: string, property: string) => {
            const declarations: postcss.Declaration[] = [];
            result.root.walkDecls(property, declaration => {
                const rule = declaration.parent;
                if (rule?.type === 'rule' && rule.selector.includes(selector) && rule.parent?.type !== 'atrule') declarations.push(declaration);
            });
            return declarations.filter(declaration => declaration.important).map(declaration => declaration.value);
        };
        expect(values('[data-car-settings-page]', 'padding')).toContain('0');
        expect(values('[data-car-settings-page]', 'background')).toContain('var(--st-win)');
        for (const property of ['width', 'height']) expect(values('[data-car-settings-window]', property)).toContain('100%');
        expect(values('[data-car-settings-window]', 'border-radius')).toContain('0');
        expect(values('[data-car-settings-window]', 'box-shadow')).toContain('none');
        expect(values('[data-car-home-paused=\'true\']', 'visibility')).toContain('hidden');
        expect(values('[data-car-home-paused=\'true\']', 'animation-play-state')).toContain('paused');
        expect(values('[data-car-home-paused=\'true\']', 'display')).not.toContain('none');
    });

    it('四向墙保留播放器底部预算，嵌入目录管理面板不重复扣除且触控48px', async () => {
        const result = await compile(readFileSync('src/android/car.css', 'utf8'));
        const declarations = (marker: string) => {
            const values: Record<string, string> = {};
            result.root.walkRules(rule => {
                if (rule.selector.includes(marker)) rule.walkDecls(declaration => { values[declaration.prop] = declaration.value; });
            });
            return values;
        };
        expect(declarations('[data-car-wall-viewport]')).toMatchObject({ top: '120px', bottom: 'var(--car-player-room)' });
        expect(declarations('[data-car-home-wall-toolbar] button')).toMatchObject({ 'min-height': '48px', 'min-width': '48px' });
        expect(declarations('[data-car-directory-panel]')).toMatchObject({ left: '12px', right: '12px', top: '64px', bottom: '8px', width: 'auto' });
    });

    it('真实 Tailwind 工具类在旧核逐元素获得 @property 初值，不继承父元素的变换轴值', async () => {
        const result = await compile(`${playerTailwind} @property --inherited-probe{syntax:"<number>";inherits:true;initial-value:7}`);
        const translateY: string[] = [];
        const scaleY: string[] = [];
        result.root.walkDecls(declaration => {
            if (declaration.parent?.type !== 'rule' || !declaration.parent.selector.includes('*')) return;
            const condition = declaration.parent.parent;
            if (condition?.type !== 'atrule' || condition.name !== 'supports' || condition.params !== 'not (translate: 0)') return;
            if (declaration.prop === '--tw-translate-y') translateY.push(declaration.value);
            if (declaration.prop === '--tw-scale-y') scaleY.push(declaration.value);
        });
        expect(translateY).toContain('0');
        expect(scaleY).toContain('1');
        expect(result.css).toContain('@property --tw-translate-y');
        expect(result.css).toContain('--tw-translate-x');
        const legacy = result.root.nodes.find(node => node.type === 'atrule' && node.name === 'supports' && node.params === 'not (translate: 0)');
        expect(legacy?.toString()).not.toContain('--inherited-probe:');
    });

    it('播放器真实动态 min 最大宽度在旧核拆成两项约束，保留现代声明及响应条件', async () => {
        const result = await compile(playerTailwind);
        const fallbacks: postcss.AtRule[] = [];
        result.root.walkAtRules('supports', rule => { if (rule.params.includes('not (max-width: min(')) fallbacks.push(rule); });
        expect(fallbacks.length).toBeGreaterThan(0);
        const widths: string[] = [];
        const maxima: string[] = [];
        fallbacks.forEach(rule => rule.walkDecls(declaration => {
            if (declaration.prop === 'width') widths.push(declaration.value);
            if (declaration.prop === 'max-width') maxima.push(declaration.value);
        }));
        expect(widths).toContain('100vw');
        expect(widths).toContain('calc(100vw - 120px)');
        expect(maxima).toContain('32rem');
        expect(result.css).toContain('max-width: min(');
        expect(fallbacks.some(rule => rule.parent?.type === 'atrule' && rule.parent.name === 'media')).toBe(true);
    });

    it('为跨规则的平移、旋转、缩放与原 transform 提供组合 fallback，保留现代声明', async () => {
        const result = await compile('.x{translate:10px 20px}.y{rotate:90deg}.z{scale:2}.skew{transform:skewX(10deg)}');
        const supports = result.root.nodes.filter(node => node.type === 'atrule' && node.name === 'supports' && node.params.includes('not (translate:'));
        expect(supports.length).toBeGreaterThan(0);
        const legacy = supports.map(node => node.toString()).join('\n');
        expect(legacy).toContain('translate(10px, 20px)');
        expect(legacy).toContain('rotate(90deg)');
        expect(legacy).toContain('scale(2)');
        expect(legacy).toContain('skewX(10deg)');
        expect(legacy).toMatch(/transform:\s*var\(/);
        expect(result.css).toContain('translate:10px 20px');
        expect(result.css).toContain('rotate:90deg');
    });

    it('把含变量的现代混色隔离于 supports，保留已有背景与 URL／文本内容', async () => {
        const result = await compile('.card{background:#123456;background:color-mix(in srgb,var(--ink)20%,transparent);background-image:url("color-mix(in srgb,var(--ink),red).png");content:"color-mix(in srgb,var(--ink),red)"}');
        const backgrounds: string[] = [];
        result.root.walkDecls('background', declaration => {
            if (declaration.parent?.parent?.type !== 'atrule') backgrounds.push(declaration.value);
        });
        expect(backgrounds).toEqual(['#123456']);
        const modern = result.root.nodes.find(node => node.type === 'atrule' && node.name === 'supports' && node.params.includes('color-mix'));
        expect(modern?.toString()).toContain('color-mix(in srgb,var(--ink)20%,transparent)');
        expect(result.css).toContain('url("color-mix(in srgb,var(--ink),red).png")');
        expect(result.css).toContain('content:"color-mix(in srgb,var(--ink),red)"');
    });

    it('没有已有 fallback 的主题混色保留动态 RGB 与透明度，currentColor 不变实心', async () => {
        const result = await compile('.card{background:color-mix(in srgb,var(--bg-color)85%,transparent);border-color:color-mix(in srgb,currentColor 12%,transparent)}');
        const legacy: string[] = [];
        result.root.walkDecls(declaration => {
            if (declaration.parent?.parent?.type !== 'atrule') legacy.push(declaration.toString());
        });
        expect(legacy.join(';')).toContain('rgba(var(--bg-color-rgb), 0.85)');
        expect(legacy.join(';')).toContain('rgba(var(--text-primary-rgb, 127, 127, 127), 0.12)');
        expect(legacy.join(';')).not.toContain('color-mix(');
        const theme = { ...DEFAULT_THEME, primaryColor: '#123456', backgroundColor: '#abcdef' };
        const style = buildAppStyle({ bgMode: 'theme', isDaylight: false, theme, defaultTheme: DEFAULT_THEME, daylightTheme: DEFAULT_THEME }) as Record<string, string>;
        expect(style['--bg-color']).toBe('#abcdef');
        expect(style['--bg-color-rgb']).toBe('171, 205, 239');
        expect(style['--text-primary-rgb']).toBe('18, 52, 86');
    });

    it('重置元素继承并保留 none、条件规则和连续动画的完整关键帧', async () => {
        const result = await compile('.a{translate:none;transform:none}@media(min-width:1px){.b{rotate:90deg}}@keyframes spin{from{transform:rotate(0deg);opacity:0}to{transform:rotate(360deg);opacity:1}}');
        const supports = result.root.nodes.find(node => node.type === 'atrule' && node.name === 'supports' && node.params.includes('not (translate:'));
        expect(supports?.toString()).toContain('*,::before,::after');
        expect(supports?.toString()).toContain('--folia-transform:translate(0)');
        const keyframes: postcss.AtRule[] = [];
        if (supports?.type === 'atrule') supports.walkAtRules('keyframes', node => { keyframes.push(node); });
        expect(keyframes).toHaveLength(1);
        const frames = keyframes[0].nodes;
        expect(frames).toHaveLength(2);
        expect(keyframes[0].toString()).toContain('opacity:0');
        expect(keyframes[0].toString()).toContain('opacity:1');
        expect(keyframes[0].toString()).toContain('rotate(360deg)');
        expect(keyframes[0].toString()).not.toContain('--folia-transform:');
        expect(supports?.toString()).toContain('@media(min-width:1px)');
    });

    it('普通 Web 构建保持现代变换和混色，不插入 Android fallback', async () => {
        const source = '.a{translate:10px 20px;background:color-mix(in srgb,var(--ink)20%,transparent)}';
        const result = await compile(source, false);
        expect(result.css).toBe(source);
    });
});
