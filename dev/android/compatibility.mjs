import path from 'node:path';
import { fileURLToPath } from 'node:url';
import parseValue from 'postcss-value-parser';
import postcss from 'postcss';

// 仅 Android 使用独立入口和经典 worker，普通官方 Web／Electron 构建保持原样。
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
/** APK 已由原生窗口处理系统边距，旧内核使用会随窗口重算的传统视口单位。 */
export function androidViewportUnits() {
    return {
        postcssPlugin: 'folia-android-viewport-units',
        Declaration(declaration) {
            if (!/[dsl]v(?:h|w|min|max|b|i)\b/i.test(declaration.value)) return;
            const value = parseValue(declaration.value);
            value.walk(node => {
                if (node.type === 'function' && node.value.toLowerCase() === 'url') return false;
                if (node.type === 'word') node.value = node.value.replace(/(-?\d+(?:\.\d+)?)[dsl](v(?:h|w|min|max|b|i))\b/gi, '$1$2');
            });
            declaration.value = value.toString();
        },
    };
}

/** 旧核没有独立变换属性；用每元素重置的变量组合跨工具类的变换，现代核仍用原声明。 */
export function androidLegacyStyles() {
    return {
        postcssPlugin: 'folia-android-legacy-styles',
        OnceExit(root) {
            const transformNames = ['translate', 'rotate', 'scale', 'transform'];
            const combined = transformNames.map(name => `var(--folia-${name})`).join(' ');
            const legacy = postcss.atRule({ name: 'supports', params: 'not (translate: 0)' });
            legacy.append(postcss.parse('*,::before,::after{--folia-translate:translate(0);--folia-rotate:rotate(0deg);--folia-scale:scale(1);--folia-transform:translate(0)}').nodes);
            // Tailwind 的轴值依赖 @property initial-value；旧核既缺初值，又会错误继承父元素轴值。
            let initialValues = 0;
            root.walkAtRules('property', registration => {
                const inherits = registration.nodes?.find(node => node.type === 'decl' && node.prop === 'inherits');
                const initial = registration.nodes?.find(node => node.type === 'decl' && node.prop === 'initial-value');
                if (inherits?.value !== 'false' || !initial) return;
                legacy.nodes[0].append(initial.clone({ prop: registration.params.trim() }));
                initialValues++;
            });
            const declarations = [];
            root.walkDecls(declaration => declarations.push(declaration));
            const transformRules = new Set(declarations.filter(declaration => transformNames.includes(declaration.prop)).map(declaration => declaration.parent));
            const keyframes = new Set();
            for (const rule of transformRules) {
                let keyframe;
                for (let parent = rule.parent; parent?.type === 'atrule'; parent = parent.parent) if (parent.name.endsWith('keyframes')) keyframe = parent;
                if (keyframe) { keyframes.add(keyframe); continue; }
                const clone = rule.clone({ nodes: [] });
                for (const declaration of rule.nodes.filter(node => node.type === 'decl' && transformNames.includes(node.prop))) {
                    clone.append(declaration.clone({ prop: `--folia-${declaration.prop}`, value: legacyTransform(declaration.prop, declaration.value) }));
                    clone.append(declaration.clone({ prop: 'transform', value: combined }));
                }
                // media、layer 和 keyframes 的上下文必须保留，不能把条件工具类变成全局规则。
                let wrapped = clone;
                for (let parent = rule.parent; parent?.type === 'atrule'; parent = parent.parent) wrapped = parent.clone({ nodes: [] }).append(wrapped);
                legacy.append(wrapped);
            }
            // 同名 keyframes 会互相覆盖，必须整组保留所有帧与 opacity 等非变换属性。
            for (const keyframe of keyframes) {
                const clone = keyframe.clone();
                clone.walkRules(rule => {
                    const changes = rule.nodes.filter(node => node.type === 'decl' && transformNames.includes(node.prop));
                    if (!changes.length) return;
                    const values = new Map(changes.map(declaration => [declaration.prop, legacyTransform(declaration.prop, declaration.value)]));
                    // 帧内保留实际函数值，避免未注册的自定义属性把连续旋转变成离散跳变。
                    const value = transformNames.map(name => values.get(name) ?? `var(--folia-${name})`).join(' ');
                    rule.append(changes.at(-1).clone({ prop: 'transform', value }));
                    changes.forEach(declaration => declaration.remove());
                });
                let wrapped = clone;
                for (let parent = keyframe.parent; parent?.type === 'atrule'; parent = parent.parent) wrapped = parent.clone({ nodes: [] }).append(wrapped);
                legacy.append(wrapped);
            }
            if (legacy.nodes.length > 1 || initialValues) root.append(legacy);

            // 播放器本来是 w-full；把现有 min(32rem, viewport) 拆成 width:viewport + max-width:32rem。
            // 只匹配当前控制条，避免改变其它组件的固有宽度或任意 clamp 语义。
            for (const declaration of declarations) {
                if (declaration.prop !== 'max-width') continue;
                const value = parseValue(declaration.value).nodes.filter(node => node.type !== 'space');
                if (value.length !== 1 || value[0].type !== 'function' || value[0].value !== 'min') continue;
                const args = [[]];
                for (const node of value[0].nodes) {
                    if (node.type === 'div' && node.value === ',') args.push([]); else args.at(-1).push(node);
                }
                if (args.length !== 2) continue;
                const maximum = parseValue.stringify(args[0]).trim();
                const width = parseValue.stringify(args[1]).trim();
                if (maximum !== '32rem' || !width.includes('100vw')) continue;
                const fallback = declaration.parent.clone({ nodes: [] });
                fallback.append(declaration.clone({ prop: 'width', value: width }));
                fallback.append(declaration.clone({ value: maximum }));
                declaration.parent.after(postcss.atRule({ name: 'supports', params: 'not (max-width: min(1px, 2px))' }).append(fallback));
            }

            // preset-env 已能保护有 fallback 的混色；这里只补没有 fallback 的动态主题颜色。
            for (const declaration of declarations) {
                if (!declaration.parent || insideColorSupports(declaration)) continue;
                const parsed = parseValue(declaration.value);
                let hasMix = false;
                parsed.walk(node => {
                    if (node.type !== 'function') return;
                    if (node.value.toLowerCase() === 'url') return false;
                    if (node.value.toLowerCase() === 'color-mix') { hasMix = true; return false; }
                });
                if (!hasMix) continue;
                const rule = declaration.parent;
                // 已有显式兼容声明时，优先保留作者选择的颜色；变量替换后无效不能覆盖它。
                const previous = rule.nodes.slice(0, rule.nodes.indexOf(declaration)).some(node => node.type === 'decl' && node.prop === declaration.prop);
                if (!previous) {
                    parsed.walk(node => {
                        if (node.type !== 'function') return;
                        if (node.value.toLowerCase() === 'url') return false;
                        if (node.value.toLowerCase() === 'color-mix') {
                            node.type = 'word'; node.value = legacyMix(node); delete node.nodes;
                        }
                    });
                    declaration.cloneBefore({ value: parsed.toString() });
                }
                const modern = postcss.atRule({ name: 'supports', params: '(color: color-mix(in srgb, red, blue))' });
                modern.append(rule.clone({ nodes: [] }).append(declaration.clone()));
                rule.after(modern);
                declaration.remove();
            }
        },
    };
}

/** 独立属性的顺序固定为 translate → rotate → scale → transform，与 CSS Transforms 一致。 */
function legacyTransform(property, value) {
    if (property === 'transform') return value === 'none' ? 'translate(0)' : value;
    if (value === 'none') return property === 'scale' ? 'scale(1)' : property === 'rotate' ? 'rotate(0deg)' : 'translate(0)';
    const parts = parseValue(value).nodes.filter(node => node.type !== 'space').map(node => parseValue.stringify(node));
    if (property === 'rotate') {
        if (parts.length === 2 && /^[xyz]$/i.test(parts[0])) return `rotate${parts[0].toUpperCase()}(${parts[1]})`;
        return parts.length === 4 ? `rotate3d(${parts.join(', ')})` : `rotate(${value})`;
    }
    return `${property}${parts.length === 3 ? '3d' : ''}(${parts.join(', ')})`;
}

function insideColorSupports(declaration) {
    for (let parent = declaration.parent; parent; parent = parent.parent) {
        if (parent.type === 'atrule' && parent.name === 'supports' && parent.params.includes('color-mix')) return true;
    }
    return false;
}

/** 混透明色可准确保留 alpha；主题 RGB 随原来的主题更新，不把淡色背景变成实心文字色。 */
function legacyMix(node) {
    const groups = [[]];
    for (const child of node.nodes) {
        if (child.type === 'div' && child.value === ',') groups.push([]); else groups.at(-1).push(child);
    }
    const colors = groups.slice(1).map(nodes => parseValue.stringify(nodes).trim());
    const transparent = colors.findIndex(color => /^transparent(?:\s|$)/i.test(color));
    const source = colors[transparent === 0 ? 1 : 0] ?? 'currentColor';
    const weight = source.match(/\s*(\d+(?:\.\d+)?)%$/);
    const color = source.replace(/\s*\d+(?:\.\d+)?%$/, '');
    if (transparent >= 0) {
        const otherWeight = colors[transparent].match(/\s+(\d+(?:\.\d+)?)%$/);
        const alpha = weight ? Number(weight[1]) / 100 : otherWeight ? 1 - Number(otherWeight[1]) / 100 : 0.5;
        const variable = color.match(/^var\((--(?:bg-color|text-primary|text-secondary|text-accent|text-on-accent))(?:,.*)?\)$/);
        const channels = variable ? `var(${variable[1]}-rgb)` : 'var(--text-primary-rgb, 127, 127, 127)';
        return `rgba(${channels}, ${Math.max(0, Math.min(1, alpha))})`;
    }
    // 不透明的多色插值在旧核使用原主题基色，避免无效颜色把文字/背景清空。
    return color.includes('color-mix(') ? legacyMix(parseValue(color).nodes[0]) : color;
}
export function androidCompatibilityPlugin(worker = false) {
    let enabled = false;
    return {
        name: worker ? 'folia-android-worker-compatibility' : 'folia-android-compatibility',
        configResolved() { enabled = process.env.FOLIA_ANDROID === 'true'; },
        transformIndexHtml: {
            order: 'pre',
            handler(html) {
                if (!enabled || worker) return html;
                return html.replace('src="/src/index.tsx"', 'src="/src/android/bootstrap.ts"')
                    .replace(/<html\b([^>]*)>/, '<html$1 data-folia-car="true">');
            },
        },
        transform(code, id) {
            if (!enabled || !worker || !/\.worker\.[cm]?[jt]sx?(?:\?|$)/.test(id)) return;
            return { code: `import ${JSON.stringify(path.join(root, 'src/android/compat/standardRuntime.ts'))};\nimport '@formatjs/intl-segmenter/polyfill.js';\n${code}`, map: null };
        },
    };
}
