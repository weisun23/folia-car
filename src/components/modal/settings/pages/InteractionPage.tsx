import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { isGridLibraryActive, useIsGridLibraryActive } from '../../../../library/app/gridLibraryActive';
import { COMMAND_PALETTE_COMMANDS, getAvailableCommandPaletteCommands } from '../../../command-palette/commandRegistry';
import { getCommandTitle } from '../../../command-palette/commandText';
import { useInteractionSettingsStore } from '../../../../stores/useInteractionSettingsStore';
import { useSettingsModalStore } from '../../../../stores/useSettingsModalStore';
import { Group, Row, Segmented, Select, option, type SettingsGroupDef, type SettingsOptionDef } from '../kit';

// src/components/modal/settings/pages/InteractionPage.tsx
// 车机触摸操作：常用命令固定槽位与网格操作按钮的滑动目标。

const PALETTE: SettingsGroupDef = { id: 'pinnedCommands', titleKey: 'options.settingsHeadingCommandPalette' };
const GRIDS: SettingsGroupDef = { id: 'gridActionButton', titleKey: 'options.settingsHeadingGrids' };

const O = {
    pinned: option(PALETTE, 'pinnedCommandSlots', 'options.pinnedCommands'),
    slideTarget: option(GRIDS, 'gridSlideTarget', 'options.gridSlideTarget', { available: isGridLibraryActive }),
};

export const OPTIONS: SettingsOptionDef[] = Object.values(O);

const InteractionPage: React.FC = () => {
    const { t } = useTranslation();
    const isGridActive = useIsGridLibraryActive();
    const { pinnedCommandIds, setPinnedCommandId } = useSettingsModalStore(useShallow(state => ({
        pinnedCommandIds: state.pinnedCommandIds,
        setPinnedCommandId: state.setPinnedCommandId,
    })));
    const interaction = useInteractionSettingsStore(useShallow(state => ({
        slideTarget: state.gridActionButtonSlideTarget,
        setSlideTarget: state.setGridActionButtonSlideTarget,
    })));

    // The titles of the whole registry, resolved once per language: every pick list here reads them.
    // 不传当前界面上下文，只排除平台不可用和隐藏命令，保留尚未进入对应界面的可固定动作。
    const commands = useMemo(() => {
        const available = getAvailableCommandPaletteCommands();
        // 本机不可用的旧选项只在原槽位显示名称，不丢失保存值，也不在其他槽位新增入口。
        const saved = COMMAND_PALETTE_COMMANDS.filter(command => pinnedCommandIds.includes(command.id)
            && !available.some(candidate => candidate.id === command.id));
        return [...available, ...saved].map(command => ({ value: command.id, label: getCommandTitle(command, t) }));
    }, [pinnedCommandIds, t]);
    return (
        <>
            <Group def={PALETTE}>
                <Row option={O.pinned} hint={t('options.pinnedCommandsDesc')}>
                    {pinnedCommandIds.map((commandId, slot) => (
                        <Select
                            key={slot}
                            name={t('options.pinnedCommandSlot', { index: slot + 1 })}
                            value={commandId ?? ''}
                            options={[
                                { value: '', label: t('options.pinnedCommandNone') },
                                // A command pinned in one slot is not offered in the others.
                                ...commands.filter(command => command.value === commandId || !pinnedCommandIds.includes(command.value)),
                            ]}
                            onChange={value => setPinnedCommandId(slot, value || null)}
                        />
                    ))}
                </Row>
            </Group>

            <Group def={GRIDS}>
                {isGridActive && (
                    <Row
                        option={O.slideTarget}
                        hint={interaction.slideTarget === 'filter'
                            ? t('options.gridSlideTargetFilterDesc')
                            : t('options.gridSlideTargetCommandPaletteDesc')}
                        note={t('options.gridSlideTargetDesc')}
                    >
                        <Segmented
                            value={interaction.slideTarget}
                            options={[
                                { value: 'filter', label: t('options.gridSlideTargetFilter') },
                                { value: 'command-palette', label: t('options.gridSlideTargetCommandPalette') },
                            ]}
                            onChange={interaction.setSlideTarget}
                        />
                    </Row>
                )}
            </Group>
        </>
    );
};

export default InteractionPage;
