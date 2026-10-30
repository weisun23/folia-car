import { ONBOARDING_ILLUSTRATION } from './ponderOnboardingShared';
import type { PonderSceneScript, PonderTargetDefinition } from '../../../../types/ponder';

// src/components/ponder/targets/basics/ponderBasics.target.ts
// 思索自己怎么用。
//
// 从 help-page 拆出来的详细说明：入门页只概述思索能做什么，「悬停出提示、长按 G、整页 Ctrl+G、
// 触屏那颗灯泡、看够了怎么关」这些都是具体操作，属于导航页上的一条，不属于总览。

const illustration = ONBOARDING_ILLUSTRATION;


const wholePage: PonderSceneScript = {
    id: 'help-page-whole-page',
    titleKey: 'ponder.scenes.helpPageWholePage',
    anchors: illustration,
    steps: [
        { kind: 'highlight', id: 'dimPage', anchor: 'page', intensity: [0.35, 0], durationMs: 400, keyframe: true },
        { kind: 'highlight', id: 'markBulb', anchor: 'touchBulb', intensity: [0, 0.9], durationMs: 440, withPrevious: true },
        {
            kind: 'caption', id: 'touch',
            textKey: 'ponder.captions.onboarding.touchBulb',
            pointTo: { anchor: 'touchBulb' }, durationMs: 6200, withPrevious: true,
        },
        { kind: 'pause', id: 'readTouch' },
    ],
};


export default {
    id: 'ponder-basics',
    titleKey: 'ponder.targets.ponderBasics',
    category: 'basics',
    summaryKey: 'ponder.summaries.ponder_basics',
    hoverSelector: null,
    scenes: [wholePage],
} satisfies PonderTargetDefinition;
