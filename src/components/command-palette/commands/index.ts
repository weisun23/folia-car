import type { CommandPaletteCommand } from '../types';
import { filterViewCommand } from './filterViewCommand';
import { gridCommands } from './gridCommands';
import { directoryCommands } from './directoryCommands';
import { artistCommands } from './artistCommands';
import { searchCommands } from './searchCommands';
import { playbackCommands } from './playbackCommands';
import { settingsCommands } from './settingsCommands';
import { hifiCommands } from './hifiCommands';
import { navigationCommands } from './navigationCommands';
import { panelCommands } from './panelCommands';
import { modsCommands } from './modsCommands';
import { visualizerCommands } from './visualizerCommands';

// src/components/command-palette/commands/index.ts
// The one place that decides cross-group ordering; each group file owns its internal order.

const assertUniqueCommandIds = (commands: CommandPaletteCommand[]) => {
    const seen = new Set<string>();
    commands.forEach(command => {
        if (seen.has(command.id)) {
            throw new Error(`[CommandPalette] Duplicate command id "${command.id}"`);
        }
        seen.add(command.id);
    });
    return commands;
};

export const ALL_COMMAND_PALETTE_COMMANDS: CommandPaletteCommand[] = assertUniqueCommandIds([
    filterViewCommand,
    ...gridCommands,
    ...directoryCommands,
    ...artistCommands,
    ...searchCommands,
    ...playbackCommands,
    ...settingsCommands,
    ...hifiCommands,
    ...navigationCommands,
    ...panelCommands,
    ...modsCommands,
    ...visualizerCommands,
]);



// What the palette shows before anything is typed, after recently used commands. Declared so
// that inserting a command into a group file cannot silently change the opening screen.
// Play and Pause are deliberately absent: each is a no-op in the other state, so the opening
// screen would always show one dead entry.
export const DEFAULT_LANDING_COMMAND_IDS = [
    'queue',
    'search-current',
    'playback-volume',
    'playback-next',
    'playback-prev',
    'playback-shuffle',
    'playback-loop',
    'panel-queue',
    'settings-options',
    'settings-appearance',
];
