import React from 'react';
import { FoldedGroup, type SettingsGroupDef, type SettingsOptionDef } from '../kit';
import AppearancePage, { OPTIONS as APPEARANCE_OPTIONS } from './AppearancePage';
import PlayerPage, { OPTIONS as PLAYER_OPTIONS } from './PlayerPage';
import HomePage, { OPTIONS as HOME_OPTIONS } from './HomePage';
import InteractionPage, { OPTIONS as INTERACTION_OPTIONS } from './InteractionPage';
import GraphicsPage, { OPTIONS as GRAPHICS_OPTIONS } from './GraphicsPage';

// 显示页常用主题与AI配色直接展示，细碎布局及动效沿用原页并折叠到高级区域。
const ADVANCED: SettingsGroupDef = { id: 'advancedDisplay', titleKey: 'options.settingsHeadingAdvancedDisplay' };
export const OPTIONS: SettingsOptionDef[] = [...APPEARANCE_OPTIONS, ...PLAYER_OPTIONS, ...HOME_OPTIONS, ...INTERACTION_OPTIONS, ...GRAPHICS_OPTIONS];
const DisplayPage: React.FC = () => <>
    <AppearancePage />
    <FoldedGroup def={ADVANCED}>
        <PlayerPage />
        <HomePage />
        <InteractionPage />
        <GraphicsPage />
    </FoldedGroup>
</>;
export default DisplayPage;
