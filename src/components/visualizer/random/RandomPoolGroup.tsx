import React, { useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Group, PictureChecks, Row, Toggle, Value, type SettingsGroupDef } from '../../modal/settings/kit';
import { drawRandomPoolChoice } from './lyricStyleChoices';
import { useRandomPool } from './useRandomPool';

// src/components/visualizer/random/RandomPoolGroup.tsx
// The 歌词动画 tab of the lyric style window while 随机 is chosen on the shelf: the random pool as
// tiles of the built-in styles, each switched on and off by itself, and the style this song drew.
// A tile shows the style's glyph, not a live picture: the shelf above has those already, and
// fourteen more would only cost. No style's own options are here: random plays each style with
// the tuning it keeps.

const GROUP: SettingsGroupDef = { id: 'random-visualizer-modes', titleKey: 'options.randomPool' };

const RandomPoolGroup: React.FC = () => {
    const { t } = useTranslation();
    const pool = useRandomPool();
    const gridRef = useRef<HTMLDivElement>(null);
    const groupId = useId();

    return (
        <Group
            def={GROUP}
            action={(
                <span className="flex items-center gap-1.5">
                    <span className="text-xs text-[color:var(--st-t3)]">{pool.countLabel}</span>
                    <Button variant="quiet" disabled={pool.allOn} onClick={() => pool.selectAll(gridRef.current)}>{t('options.randomVisualizerSelectAll')}</Button>
                </span>
            )}
            foot={t('options.randomPoolDesc')}
        >
            <Row label={t('options.randomVisualizerCurrentStyle')}>
                <Value>{pool.currentLabel} · {pool.currentPerformanceLabel}</Value>
            </Row>
            <p className="px-4 py-3 text-xs leading-5 text-[color:var(--st-t2)]">{t('options.visualizerCostNote')}</p>
            <div ref={gridRef} className="pb-3 pt-1">
                {pool.groups.map(group => <div key={group.tier} data-visualizer-cost={group.tier} className="mb-4 px-2 last:mb-0">
                    <div className="car-style-heading flex flex-wrap items-center justify-between gap-x-3 px-1">
                        <h3 id={`${groupId}-${group.tier}`} className="text-sm font-semibold text-[color:var(--st-t1)]">{t(`options.visualizerCost_${group.tier}`)}</h3>
                        <span className="flex items-center gap-1.5">
                            <span className="text-xs text-[color:var(--st-t3)]">{t('options.randomPoolCount', { selected: group.modes.length, total: group.options.length })}</span>
                            {/* 部分选中仍开启，旁边的计数说明实际范围；写入沿用本组候选守护。 */}
                            <Toggle
                                checked={group.modes.length > 0}
                                onChange={enabled => group.setModes(enabled ? group.options.map(option => option.value) : [])}
                                labelledBy={`${groupId}-${group.tier}`}
                            />
                        </span>
                        <p className="w-full pb-2 pt-1 text-xs leading-5 text-[color:var(--st-t2)]">{t(`options.visualizerCostHint_${group.tier}`)}</p>
                    </div>
                    <PictureChecks
                        value={group.modes}
                        options={group.options}
                        picture={drawRandomPoolChoice}
                        columns={4}
                        compact
                        onChange={group.setModes}
                        least={group.least}
                        onRefuse={pool.refuse}
                        label={`${t('options.randomPool')} · ${t(`options.visualizerCost_${group.tier}`)}`}
                    />
                </div>)}
            </div>
        </Group>
    );
};

export default RandomPoolGroup;
