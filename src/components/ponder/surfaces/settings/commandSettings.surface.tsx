import React from 'react';
import { ChevronDown, Command, Search } from 'lucide-react';
import PonderSurfaceStateLayer, { PonderSurfaceBase } from '../PonderSurfaceStateLayer';
import { SettingsHeading as Heading, type PonderSettingsSurfaceProps as SurfaceProps } from './ponderSettingsParts';
import type { PonderRelativeRect } from '../../../../types/ponder';
import { PINNED_COMMANDS_GEOMETRY as P } from './commandSettings.geometry';
import { relativeRectStyle } from '../relativeRectStyle';
import type { PonderSurfaceDeclarations } from '../surfaceDeclarations';

// src/components/ponder/surfaces/settings/commandSettings.surface.tsx
// 命令窗口的固定命令设置与触摸预览。

/** 一个命令下拉：左边一行占位文字，右端一枚折角。 */
const CommandSelect: React.FC<{
    rect: PonderRelativeRect;
    line: string;
    outline: string;
    accent?: string;
    marker: string;
}> = ({ rect, line, outline, accent, marker }) => (
    <span
        {...{ [marker]: true }}
        className="flex items-center gap-[5%] rounded-lg border px-[5%]"
        style={{ ...relativeRectStyle(rect), borderColor: accent ?? outline }}
    >
        <Command className="h-3 w-3 shrink-0 opacity-55" style={accent ? { color: accent } : undefined} />
        <span className="h-1.5 flex-1 rounded-full" style={{ backgroundColor: accent ?? line, opacity: accent ? 0.8 : 1 }} />
        <ChevronDown className="h-3 w-3 shrink-0 opacity-45" />
    </span>
);

/** 卡片顶上那两行：一行标题、一行说明。 */
const CardCopy: React.FC<{ rect: PonderRelativeRect; line: string }> = ({ rect, line }) => (
    <div className="flex flex-col justify-center gap-[18%]" style={relativeRectStyle(rect)}>
        <span className="h-1.5 w-[34%] rounded-full" style={{ backgroundColor: line }} />
        <span className="h-1 w-[66%] rounded-full opacity-45" style={{ backgroundColor: line }} />
    </div>
);

/**
 * 固定命令。
 *
 * 设置这边只有三个下拉，讲不出任何东西；这一组真正的样子在命令窗口底下那一排。
 * 所以结果层整屏换成窗口本身：上半是会随使用重排的列表，下半是三颗不动的。
 */
const PonderPinnedCommandsSurface: React.FC<SurfaceProps> = ({ accent, line, outline, registerStateNode }) => (
    <div className="absolute inset-0 overflow-hidden" data-ponder-pinned-commands-structure>
        <PonderSurfaceBase registerStateNode={registerStateNode}>
            <Heading rect={P.heading} line={line} />
            <div className="rounded-xl border" style={{ ...relativeRectStyle(P.card), borderColor: outline }} />
            <CardCopy rect={P.copy} line={line} />
            {([
                ['data-ponder-pinned-slot-first', P.slotFirst],
                ['data-ponder-pinned-slot-second', P.slotSecond],
                ['data-ponder-pinned-slot-third', P.slotThird],
            ] as const).map(([marker, rect], index) => (
                // 标记挂在整列上而不是那个下拉上：真实界面里「槽位 N」那行小字和下拉是一对，
                // 只框住下拉的话，高亮会从它上面那行标题旁边切过去。
                <div key={marker} {...{ [marker]: true }} className="flex flex-col justify-end gap-[14%]" style={relativeRectStyle(rect)}>
                    <span className="h-1 w-[38%] rounded-full opacity-45" style={{ backgroundColor: line }} />
                    <span className="flex h-[52%] items-center gap-[6%] rounded-lg border px-[6%]" style={{ borderColor: outline }}>
                        <span className="h-1.5 flex-1 rounded-full" style={{ backgroundColor: index === 2 ? line : accent, opacity: index === 2 ? 1 : 0.75 }} />
                        <ChevronDown className="h-3 w-3 shrink-0 opacity-45" />
                    </span>
                </div>
            ))}
        </PonderSurfaceBase>

        {/* 配出来的东西长在这儿：窗口下面那一排三颗胶囊，位置固定，不随使用重排。 */}
        <PonderSurfaceStateLayer state="palette-preview" registerStateNode={registerStateNode} replaces>
            <div
                data-ponder-pinned-palette
                className="rounded-2xl border"
                style={{ ...relativeRectStyle(P.palette), borderColor: outline, backgroundColor: 'rgba(0,0,0,0.4)' }}
            >
                <div className="absolute inset-x-[5%] top-[8%] flex h-[12%] items-center gap-[3%]">
                    <Search className="h-[70%] w-auto opacity-45" />
                    <span className="h-[26%] flex-1 rounded-full" style={{ backgroundColor: line }} />
                </div>
                <div
                    data-ponder-pinned-palette-list
                    className="flex flex-col justify-evenly"
                    style={relativeRectStyle(P.paletteList)}
                >
                    {[80, 62, 90, 54].map(width => (
                        <span key={width} className="flex items-center gap-[3%]">
                            <Command className="h-2.5 w-2.5 shrink-0 opacity-40" />
                            <span className="h-1 rounded-full" style={{ width: `${width}%`, backgroundColor: line }} />
                        </span>
                    ))}
                </div>
            </div>
            <div data-ponder-pinned-row className="grid grid-cols-3 gap-[3%]" style={relativeRectStyle(P.pinnedRow)}>
                {[0, 1, 2].map(index => (
                    <span
                        key={index}
                        data-ponder-pinned-chip
                        className="flex items-center justify-center gap-[8%] rounded-full border"
                        style={{ borderColor: accent }}
                    >
                        <Command className="h-2.5 w-2.5 shrink-0" style={{ color: accent }} />
                        <span className="h-1 w-[42%] rounded-full" style={{ backgroundColor: line }} />
                    </span>
                ))}
            </div>
        </PonderSurfaceStateLayer>
    </div>
);

export default {
    'pinned-commands-settings': PonderPinnedCommandsSurface,
} satisfies PonderSurfaceDeclarations;
