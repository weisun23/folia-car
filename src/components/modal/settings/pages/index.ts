import React from 'react';
import type { SettingsOptionDef } from '../kit';
import type { SettingsSectionId } from '../navigation/settingsNavModel';
import * as account from './AccountPage';
import * as car from './CarPage';
import * as display from './DisplayPage';
import * as lyrics from './LyricsPage';
import * as playback from './PlaybackPage';
import * as storage from './StoragePage';

// src/components/modal/settings/pages/index.ts
// The page of every settings category. A category in settingsNavModel without an entry here does
// not compile.

type PageModule = { default: React.FC; OPTIONS: readonly SettingsOptionDef[] };

/** Each category's page file. Its component and its options are read from the one file, so the two cannot be paired wrongly. */
const PAGE_MODULES: Record<SettingsSectionId, PageModule> = {
    account,
    playback: {
        default: () => React.createElement(React.Fragment, null, React.createElement(playback.default), React.createElement(lyrics.default)),
        OPTIONS: [...playback.OPTIONS, ...lyrics.OPTIONS],
    },
    display,
    storage,
    car,
};

const fromPages = <T>(read: (page: PageModule) => T) => (
    Object.fromEntries(Object.entries(PAGE_MODULES).map(([section, page]) => [section, read(page)])) as Record<SettingsSectionId, T>
);

/** What the dialog draws for a category. */
export const SETTINGS_PAGES: Record<SettingsSectionId, React.FC> = fromPages(page => page.default);

/** The options each page declares, which is what the settings search can find on it. */
export const SETTINGS_PAGE_OPTIONS: Record<SettingsSectionId, readonly SettingsOptionDef[]> = fromPages(page => page.OPTIONS);
