import { Droplets, Languages, ListFilter, Sparkles, Volume2 } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

// src/components/modal/newFeaturesRelease.ts

type NewFeatureCard = {
    id: string;
    icon: LucideIcon;
};

type NewFeaturesRelease = {
    i18nKey: string;
    /** 重大更新：介绍上方显示「<代号> Update · 重大更新」标签；代号不翻译，文案在 help.majorUpdateLabel。 */
    majorUpdate?: { codename: string };
    features: NewFeatureCard[];
};

/** 版本说明对应的发布版本，独立于已移除的操作教程。 */
export const RELEASE_NOTES_AUTO_OPEN_VERSION: string | null = '0.7.23';

// Defines the current release's cards; their localized text lives under i18nKey in every locale.
export const NEW_FEATURES_RELEASE: NewFeaturesRelease = {
    i18nKey: 'releaseNotes.v0_7_23',
    features: [
        { id: 'smartBalance', icon: Volume2 },
        { id: 'lyricFilter', icon: ListFilter },
        { id: 'temperaInk', icon: Droplets },
        { id: 'vietnamese', icon: Languages },
        { id: 'moreDetails', icon: Sparkles },
    ],
};
