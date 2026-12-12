// Provider-neutral FM choices shared by adapters, persisted settings and the mode picker.
export type PersonalFmModeId = 'DEFAULT' | 'FAMILIAR' | 'EXPLORE' | 'SCENE_RCMD' | 'PUZZLE_MODE_RCMD';
export type PersonalFmSceneCategory = 'mood' | 'activity' | 'genre' | 'language' | (string & {});
export type PersonalFmModeEntry = {
    id: PersonalFmModeId;
    labelKey: string;
    labelFallback: string;
    /** Pinyin, full and initials, so the picker answers to a keyboard that types no Chinese. */
    keywords: string[];
};
export type PersonalFmSceneEntry = { id: string; category: PersonalFmSceneCategory; labelKey: string; labelFallback: string; keywords: string[] };
export type PersonalFmSelection = {
    /** 附加电台只在本轮播放期间生效，不写入私人 FM 的持久偏好。 */
    station?: string;
    mode: PersonalFmModeId;
    /** Only meaningful for SCENE_RCMD; every other mode rejects a submode. */
    scene: string | null;
};
export type PersonalFmCatalog = {
    /** 额外电台名称跟随界面语言，播放器可区分不同电台的同名模式。 */
    stationNameKey?: string;
    modes: PersonalFmModeEntry[];
    scenes: PersonalFmSceneEntry[];
    categories: { id: PersonalFmSceneCategory; labelKey: string; labelFallback: string }[];
};
