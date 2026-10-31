import { defineCommand } from '../commandFactories';
import { backgroundPickerSurface, visualizerPickerSurface } from '../surfaces/pickerSurface';
import { LayoutGrid, Wallpaper } from 'lucide-react';
import type { CommandPaletteCommand } from '../types';
import { createBackgroundCommand, createToggleCommand, createVisualizerCommand } from '../commandFactories';
import { lyricSegmentationCommand } from './lyricSegmentationCommand';
import { VISUALIZER_REGISTRY } from '../../visualizer/registry';
import { VISUALIZER_BACKGROUND_REGISTRY } from '../../visualizer/backgrounds/registry';

// src/components/command-palette/commands/visualizerCommands.ts
// Commands in the `visualizer` group: switching lyric animation modes and background layouts.
//
// The command that switches to a lyric style or to a background is written in that mode's own
// entry.tsx (`command`) and listed here in registry order, so a new mode adds no line to this file.
// A mod's mode has no command of its own; the two pickers list it.

export const visualizerCommands: CommandPaletteCommand[] = [
    lyricSegmentationCommand,
    defineCommand({
        id: 'visualizer-picker',
        group: 'visualizer',
        title: 'Pick a visualizer',
        description: 'Browse lyric animation modes and click one to switch',
        keywords: ['visualizer picker', 'pick visualizer', 'browse visualizers', '可视化选择器', '选择可视化', '歌词动画选择'],
        icon: LayoutGrid,
        requiresInput: true,
        surface: visualizerPickerSurface,
        placeholder: context => context.shared.t('commandPalette.pickerFilterPlaceholder', 'Type to filter, then click or press Enter'),
        execute: () => false,
    }),
    defineCommand({
        id: 'background-picker',
        group: 'visualizer',
        title: 'Pick a background',
        description: 'Browse background layouts and click one to switch',
        keywords: ['background picker', 'pick background', 'browse backgrounds', '背景选择器', '选择背景'],
        icon: Wallpaper,
        requiresInput: true,
        surface: backgroundPickerSurface,
        placeholder: context => context.shared.t('commandPalette.pickerFilterPlaceholder', 'Type to filter, then click or press Enter'),
        execute: () => false,
    }),
    ...VISUALIZER_REGISTRY.flatMap(({ mode, command }) => (
        command ? [createVisualizerCommand(mode, command.title, command.description, command.keywords)] : []
    )),
    createToggleCommand(
        'visualizer-toggle-glow-blur-quantize',
        'visualizer',
        'Fix lyric animation freeze on Linux',
        'Change how some lyric animations draw their glow, fixing occasional freezes after long playback on Linux',
        ['lyric freeze', 'freeze fix', 'linux', 'glow', 'fd leak', 'stepped glow', '歌词卡死', '动画卡死', '画面定格', '发光半径分档', '发光', 'faguangbanjing', 'fgbj'],
        context => context.visualizer.toggleGlowBlurQuantize(),
    ),
    createToggleCommand('visualizer-toggle-random-per-song', 'visualizer', 'Random visualizer for every song', 'Toggle a random lyric animation mode whenever the song changes', ['random visualizer', 'random animation', 'per song', '随机歌词动画', '每首歌随机动画'], context => context.visualizer.toggleRandomVisualizerModePerSong()),
    ...VISUALIZER_BACKGROUND_REGISTRY.flatMap(({ mode, command }) => [
        ...(command ? [createBackgroundCommand(mode, command.title, command.description, command.keywords)] : []),
    ]),
];
