import type { PonderAnchorSource, PonderSceneScript, PonderTargetDefinition } from '../../../../types/ponder';

// src/components/ponder/targets/command/commandPalette.target.ts
// 命令窗口本身，作为一个可单独思索的组件。
//
// 和播放页那一章的分工：播放页讲「它在哪、怎么叫出来」，这里讲「叫出来之后它怎么用」。
// 两章分别说明挑选命令与输入命令参数。
//
// 窗口画成整屏居中的一块，而不是嵌在播放页里：这个组件在哪个页面都是同一个窗口，
// 摆进某个页面反而暗示它只属于那一页。

const palette = {
    kind: 'synthetic',
    rect: { left: 0.5, top: 0.16, width: 0.52, height: 0.5, anchorX: 'center' },
    role: 'surface',
    surfaceKind: 'palette',
    labelKey: 'ponder.anchors.pages.commandPalette',
} satisfies PonderAnchorSource;

const anchors = {
    palette,
    /** 顶上那条输入行。命令是搜出来的，不是翻出来的，所以一切都从这里开始。 */
    input: {
        kind: 'relative', from: 'palette',
        rect: { left: 0.04, right: 0.04, top: 0.03, height: 0.16 },
        role: 'region', labelKey: 'ponder.anchors.commandPalette.input',
    },
    /** 输入行下面的结果列表。 */
    results: {
        kind: 'relative', from: 'palette',
        rect: { left: 0.04, right: 0.04, top: 0.24, bottom: 0.04 },
        role: 'region', labelKey: 'ponder.anchors.commandPalette.results',
    },
    /** 结果里的第一条，回车执行的就是它。 */
    firstResult: {
        kind: 'relative', from: 'palette',
        rect: { left: 0.04, right: 0.04, top: 0.26, height: 0.2 },
        role: 'region', labelKey: 'ponder.anchors.commandPalette.firstResult',
    },
} satisfies PonderSceneScript['anchors'];

/** 第一章：搜出来，回车执行。 */
const searchAndRun: PonderSceneScript = {
    id: 'command-palette-search',
    titleKey: 'ponder.scenes.commandPaletteSearch',
    anchors,
    steps: [
        { kind: 'highlight', id: 'markInput', anchor: 'input', intensity: [0, 0.7], durationMs: 420, keyframe: true },
        {
            kind: 'caption', id: 'type',
            textKey: 'ponder.captions.commandPalette.type',
            pointTo: { anchor: 'input' }, durationMs: 5000, withPrevious: true,
        },
        { kind: 'pause', id: 'readType' },

        { kind: 'highlight', id: 'markFirst', anchor: 'firstResult', intensity: [0, 0.85], durationMs: 420, keyframe: true },
        { kind: 'keypress', id: 'enter', keys: ['↑', '↓', 'Enter'], at: { anchor: 'results', y: 1, offset: { y: 16 } }, durationMs: 1200, withPrevious: true },
        {
            kind: 'caption', id: 'run',
            textKey: 'ponder.captions.commandPalette.run',
            pointTo: { anchor: 'firstResult' }, durationMs: 4800, withPrevious: true,
        },
        { kind: 'pause', id: 'readRun' },
    ],
};

/** 第二章：需要参数的命令会变成一枚 pill，窗口留在原地继续收参数。 */
const argumentMode: PonderSceneScript = {
    id: 'command-palette-argument',
    titleKey: 'ponder.scenes.commandPaletteArgument',
    anchors,
    steps: [
        { kind: 'highlight', id: 'markInput', anchor: 'input', intensity: [0, 0.7], durationMs: 420, keyframe: true },
        { kind: 'keypress', id: 'space', keys: ['命令名', '空格'], at: { anchor: 'input', y: 1, offset: { y: 16 } }, durationMs: 1200, withPrevious: true },
        {
            kind: 'caption', id: 'pill',
            textKey: 'ponder.captions.commandPalette.pill',
            pointTo: { anchor: 'input' }, durationMs: 5600, withPrevious: true,
        },
        { kind: 'pause', id: 'readPill' },

        { kind: 'keypress', id: 'flagKeys', keys: ['--'], at: { anchor: 'results', y: 0, offset: { y: -14 } }, durationMs: 1000, keyframe: true },
        {
            kind: 'caption', id: 'flags',
            textKey: 'ponder.captions.commandPalette.flags',
            pointTo: { anchor: 'results' }, durationMs: 5400, withPrevious: true,
        },
        { kind: 'pause', id: 'readFlags' },
    ],
};


export default {
    id: 'command-palette',
    titleKey: 'ponder.targets.commandPalette',
    category: 'basics',
    summaryKey: 'ponder.summaries.command_palette',
    // 窗口开着的时候才指得到它；关着时从别处的「本页可单独思索的组件」进来。
    hoverSelector: '[data-testid="command-palette-panel"]',
    relatedTargetIds: ['panel-slide'],
    scenes: [searchAndRun, argumentMode],
} satisfies PonderTargetDefinition;
