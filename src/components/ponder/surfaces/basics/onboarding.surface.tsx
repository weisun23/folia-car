import React from 'react';
import { Lightbulb, Pause, Play } from 'lucide-react';
import PonderSurfaceStateLayer, { PonderSurfaceBase, type PonderSurfaceStateRegistrar } from '../PonderSurfaceStateLayer';
import { PONDER_ONBOARDING_GEOMETRY as G } from './onboarding.geometry';
import { relativeRectStyle } from '../relativeRectStyle';
import type { PonderSurfaceDeclarations } from '../surfaceDeclarations';

// src/components/ponder/surfaces/basics/onboarding.surface.tsx
// 入门教程的示意图：思索自己是怎么用的。
//
// 以页面轮廓说明触摸灯泡与教程层的关系。

type PonderOnboardingSurfaceProps = {
    accent: string;
    line: string;
    outline: string;
    registerStateNode?: PonderSurfaceStateRegistrar;
};

/** 三张卡加上下两条，一眼读得出「这是一页界面」。被指的是最右那张。 */
const PageShell: React.FC<{ accent: string; line: string; outline: string }> = ({ accent, line, outline }) => (
    <>
        <span className="rounded-full" style={{ ...relativeRectStyle(G.topBar), backgroundColor: line, opacity: 0.6 }} />
        {([
            ['data-ponder-onboarding-card-a', G.cardA, false],
            ['data-ponder-onboarding-card-b', G.cardB, false],
            ['data-ponder-onboarding-card-c', G.cardC, true],
        ] as const).map(([marker, rect, marked]) => (
            <span
                key={marker}
                {...{ [marker]: true }}
                className={`rounded-xl border${marked ? ' border-dashed' : ''}`}
                style={{
                    ...relativeRectStyle(rect),
                    borderColor: marked ? accent : outline,
                    backgroundColor: line,
                    opacity: marked ? 0.9 : 0.45,
                }}
            />
        ))}
        <span
            className="flex items-center gap-[3%] rounded-full border px-[3%]"
            style={{ ...relativeRectStyle(G.bottomBar), borderColor: outline, backgroundColor: 'rgba(255,255,255,0.04)' }}
        >
            <span className="flex aspect-square h-[54%] items-center justify-center rounded-full" style={{ backgroundColor: accent }}>
                <Pause className="h-1/2 w-1/2" style={{ color: 'rgba(9,9,11,0.85)' }} />
            </span>
            <span className="h-1.5 flex-1 rounded-full" style={{ backgroundColor: line }} />
        </span>
    </>
);

const PonderOnboardingSurface: React.FC<PonderOnboardingSurfaceProps> = ({
    accent,
    line,
    outline,
    registerStateNode,
}) => (
    <div className="absolute inset-0 overflow-hidden" data-ponder-onboarding-structure>
        <PonderSurfaceBase registerStateNode={registerStateNode}>
            <PageShell accent={accent} line={line} outline={outline} />
            {/* 图上始终画出来：真实那颗露四秒就收，但示意图要能一直被指着讲。 */}
            <span
                data-ponder-onboarding-touch-bulb
                className="flex items-center justify-center rounded-full border"
                style={{
                    ...relativeRectStyle(G.touchBulb),
                    borderColor: outline,
                    backgroundColor: 'rgba(24,24,27,0.88)',
                    color: accent,
                }}
            >
                <Lightbulb className="h-1/2 w-1/2" />
            </span>
        </PonderSurfaceBase>

        {/* 教程打开之后的样子：一整屏接管，底下的界面退成轮廓。 */}
        <PonderSurfaceStateLayer state="ponder-open" registerStateNode={registerStateNode} replaces>
            <div
                data-ponder-onboarding-stage
                className="absolute inset-[4%] flex flex-col gap-[4%] rounded-[4%] border bg-zinc-950/96 p-[4%]"
                style={{ borderColor: outline }}
            >
                <span className="flex h-[10%] shrink-0 items-center gap-[2%]">
                    <Lightbulb className="h-full w-auto" style={{ color: accent }} />
                    <span className="h-[34%] w-[26%] rounded-full" style={{ backgroundColor: line }} />
                </span>
                <div className="relative min-h-0 flex-1">
                    <span className="absolute inset-x-[18%] inset-y-[10%] rounded-xl border border-dashed" style={{ borderColor: accent, opacity: 0.8 }} />
                    <span className="absolute inset-x-[26%] bottom-[16%] h-[18%] rounded-lg border" style={{ borderColor: outline, backgroundColor: 'rgba(24,24,27,0.94)' }} />
                </div>
                <span className="flex h-[9%] shrink-0 items-center gap-[2%]">
                    <Play className="h-[70%] w-auto opacity-55" />
                    <span className="relative h-1 flex-1 rounded-full" style={{ backgroundColor: line }}>
                        <span className="absolute inset-y-0 left-0 w-[38%] rounded-full" style={{ backgroundColor: accent }} />
                    </span>
                </span>
            </div>
        </PonderSurfaceStateLayer>
    </div>
);

export default {
    'ponder-onboarding': PonderOnboardingSurface,
} satisfies PonderSurfaceDeclarations;
