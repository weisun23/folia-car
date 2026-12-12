import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import CommandPalette from '@/components/command-palette/CommandPalette';
import type { CommandPaletteContext } from '@/components/command-palette/types';
import { DEFAULT_THEME } from '@/services/baseThemes';

// 验证车机样式菜单的滚动容器可以在系统栏以内收缩，实际像素边界由旧核现场复核。
const runtime = vi.hoisted(() => ({ native: true }));
vi.mock('@/android/nativeBridge', async importOriginal => ({ ...await importOriginal<object>(), isAndroidCar: () => runtime.native }));
vi.mock('react-i18next', async importOriginal => ({ ...await importOriginal<object>(), useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'zh-CN' } }) }));

const renderPalette = (commandId = 'visualizer-picker') => renderToStaticMarkup(React.createElement(CommandPalette, {
    activeIndex: 0, activePreview: null, activeCommand: { id: commandId, title: '样式', description: '选择歌词样式', keywords: [], group: 'visualizer', execute: () => false },
    availableCommands: [], context: { scope: {} } as CommandPaletteContext, isDaylight: false, isComposing: false,
    isExecuting: false, isOpen: true, matches: [], pinnedCommands: [], query: '', theme: DEFAULT_THEME,
    onActiveCommandChange: vi.fn(), onActiveIndexChange: vi.fn(), onClose: vi.fn(), onCompositionEnd: vi.fn(),
    onCompositionStart: vi.fn(), onExecuteActive: vi.fn(async () => false), onExecuteMatch: vi.fn(async () => false),
    onExecutePinnedCommand: vi.fn(async () => false), onQueryChange: vi.fn(), onQueryCommit: vi.fn(),
}));

const renderedStyle = (html: string, attribute: string) => {
    const tag = html.match(new RegExp(`<div[^>]*${attribute}[^>]*>`))?.[0];
    return tag?.match(/style="([^"]*)"/)?.[1] ?? '';
};

describe('车机歌词样式菜单可用高度', () => {
    it('让列表及面板在搜索头和快捷栏之间收缩，取消随整窗高度增加的顶部偏移', () => {
        runtime.native = true;
        const html = renderPalette();
        expect(html).toContain('data-car-window-overlay="true"');
        expect(renderedStyle(html, 'data-folia-keyboard-window="true"')).toContain('padding-top:16px');
        expect(renderedStyle(html, 'data-folia-keyboard-window="true"')).toContain('align-items:stretch');
        expect(renderedStyle(html, 'class="w-full landscape:')).toContain('display:flex;flex-direction:column;min-height:0');
        expect(html).toMatch(/<button[^>]*h-12 w-12[^>]*aria-label="commandPalette.close"/);
        expect(renderedStyle(html, 'data-testid="command-palette-panel"')).toContain('display:flex;flex-direction:column');
        expect(renderedStyle(html, 'data-testid="command-palette-panel"')).toContain('min-height:0');
        expect(renderedStyle(html, 'data-testid="command-palette-body"')).toContain('min-height:0');
        expect(renderedStyle(html, 'data-testid="command-palette-body"')).toContain('flex:1 1 auto');
    });

    it.each([[false, 'visualizer-picker'], [true, 'volume']] as const)('保留其他平台和非样式命令布局：native=%s command=%s', (native, commandId) => {
        runtime.native = native;
        const html = renderPalette(commandId);
        expect(renderedStyle(html, 'data-folia-keyboard-window="true"')).not.toContain('padding-top:16px');
        expect(renderedStyle(html, 'data-testid="command-palette-body"')).not.toContain('flex:1 1 auto');
    });
});
