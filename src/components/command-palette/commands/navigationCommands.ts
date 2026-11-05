import type { CommandPaletteCommand } from '../types';
import { createToggleCommand, createHomeTabCommand } from '../commandFactories';
import { omni } from '../../../services/onlineMusic/omni';

// src/components/command-palette/commands/navigationCommands.ts
// Commands in the `navigation` group: moving between home tabs, the player, and window-level views.

export const navigationCommands: CommandPaletteCommand[] = [
    createToggleCommand('locate-playing-song', 'navigation', 'Locate the playing song', 'Open the album or playlist it is in and centre its card',
        ['locate', 'find playing song', 'now playing', 'where is this song', '定位', '定位当前歌曲', '正在播放的歌', '所在歌单'],
        context => context.navigation.locatePlayingSong(),
        { isAvailable: context => !context || Boolean(context.shared.currentSong) }),
    createToggleCommand('navigate-home', 'navigation', 'Go home', 'Return to home view', ['home', '首页', '主页'], context => context.navigation.navigateToHome()),
    createToggleCommand('navigate-player', 'navigation', 'Go player', 'Return to player view', ['player', '播放页', '播放器'], context => context.navigation.navigateToPlayer()),
    {
        id: 'browser-fullscreen',
        group: 'navigation',
        title: 'Fullscreen',
        description: 'Toggle browser fullscreen',
        keywords: ['full screen', 'f11', 'browser fullscreen', '全屏', '浏览器全屏'],
        execute: (_input, context) => context.navigation.toggleBrowserFullscreen(),
    },
    createHomeTabCommand('playlist', 'Open playlists', 'Open playlist home tab', ['playlist', 'playlists', '歌单']),
    createHomeTabCommand('local', 'Open local music', 'Open local music tab', ['local music', 'local', '本地', '本地音乐']),
    createHomeTabCommand('albums', 'Open albums', 'Open albums tab', ['albums', 'album', '专辑']),
    createHomeTabCommand('navidrome', 'Open Navidrome', 'Open Navidrome tab', ['navidrome', 'navi', '服务器']),
    createHomeTabCommand('radio', 'Open radio', 'Open radio tab', ['radio', 'fm', '电台']),
    {
        ...createHomeTabCommand('explore', 'Open explore', 'Open explore tab', ['explore', 'discover', 'recommendations', '探索', '推荐']),
        // Only a provider with a recommendation page of its own has the tab.
        isAvailable: context => !context || omni.getActiveCapabilities().explore === true,
    },

    ];
