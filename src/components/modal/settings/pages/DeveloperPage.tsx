import React, { useSyncExternalStore } from 'react';
import { FolderOpen } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import ConsoleLogPanel from '../../../shared/ConsoleLogPanel';
import {
    getDebugModuleSnapshot,
    openDebugLogsFolder,
    setDebugModuleState,
    subscribeToDebugModule,
    type DebugLogMode,
} from '../../../../services/debug/debugModule';
import { isConsoleCaptureEnabled, setConsoleCaptureEnabled, subscribeToConsoleLog } from '../../../../utils/consoleLogBuffer';
import { Button, Group, Reveal, Row, Segmented, Toggle, option, useSettingsKitTheme, type SettingsGroupDef, type SettingsOptionDef } from '../kit';
import { isAndroidCar } from '../../../../android/nativeBridge';

// src/components/modal/settings/pages/DeveloperPage.tsx
// 车机保留会话日志；桌面文件记录与内存监测只在非原生界面接入。

const TOOLS: SettingsGroupDef = { id: 'developerTools', titleKey: 'options.developerTools' };

const O = {
    sessionLog: option(TOOLS, 'consoleLogCapture', 'options.consoleLogCapture'),
    logToFile: option(TOOLS, 'debugLogsToFile', 'options.debugLogsToFile', { available: () => !isAndroidCar() }),
    memoryMonitor: option(TOOLS, 'memoryMonitor', 'options.memoryMonitor', { available: () => !isAndroidCar() }),
    memoryInterval: option(TOOLS, 'memoryMonitorInterval', 'options.memoryMonitorInterval', { available: () => !isAndroidCar() }),
};

export const OPTIONS: SettingsOptionDef[] = Object.values(O);

const MEMORY_INTERVALS_MS = [1000, 2000, 5000, 15000];
const MEMORY_INTERVAL_CHOICES = MEMORY_INTERVALS_MS.map(interval => ({ value: String(interval), label: `${interval / 1000}s` }));

/** Where a recording is written: a path has no spaces, so it may break anywhere. */
const filePath = (path: string | null) => path && <span className="break-all">{path}</span>;

/** 原生车机不挂载本组件，避免残留桌面控件和桌面诊断状态订阅。 */
const DesktopDeveloperTools: React.FC<{ capturing: boolean; sessionPanel: React.ReactNode }> = ({ capturing, sessionPanel }) => {
    const { t } = useTranslation();
    const debug = useSyncExternalStore(subscribeToDebugModule, getDebugModuleSnapshot);
    const modeChoices: Array<{ value: DebugLogMode; label: string }> = [
        { value: 'append', label: t('options.debugLogModeAppend') },
        { value: 'overwrite', label: t('options.debugLogModeOverwrite') },
    ];

    return (
        <>
            {/* With the session log off nothing is kept, so there is nothing to write or to read. */}
            <Reveal when={capturing}>
                <Row sub desktopOnly option={O.logToFile} hint={filePath(debug.runtimeFile ?? debug.logsRoot)}>
                    <Button icon={FolderOpen} tip={t('options.debugLogsOpenFolder')} onClick={() => void openDebugLogsFolder('runtime')} />
                    <Segmented
                        value={debug.runtimeLogMode}
                        options={modeChoices}
                        onChange={mode => void setDebugModuleState({ runtimeLogMode: mode })}
                        disabled={!debug.available || !debug.runtimeLogEnabled}
                    />
                    <Toggle checked={debug.runtimeLogEnabled} onChange={enabled => void setDebugModuleState({ runtimeLogEnabled: enabled })} />
                </Row>
                {sessionPanel}
            </Reveal>

            <Row desktopOnly option={O.memoryMonitor} hint={t('options.memoryMonitorDesc')}>
                <Toggle checked={debug.memoryMonitorEnabled} onChange={enabled => void setDebugModuleState({ memoryMonitorEnabled: enabled })} />
            </Row>
            {/* No samples are taken with the monitor off, so no file is written and no interval runs. */}
            <Reveal when={debug.memoryMonitorEnabled}>
                {/* Named by `label`, not an option: the search already lists 写入本地文件 once, for the row above. */}
                <Row sub desktopOnly label={t('options.debugLogsToFile')} hint={filePath(debug.memoryFile ?? debug.logsRoot)}>
                    <Button icon={FolderOpen} tip={t('options.debugLogsOpenFolder')} onClick={() => void openDebugLogsFolder('memory')} />
                    <Segmented
                        value={debug.memoryLogMode}
                        options={modeChoices}
                        onChange={mode => void setDebugModuleState({ memoryLogMode: mode })}
                        disabled={!debug.available || !debug.memoryLogEnabled}
                    />
                    <Toggle checked={debug.memoryLogEnabled} onChange={enabled => void setDebugModuleState({ memoryLogEnabled: enabled })} />
                </Row>
                <Row sub desktopOnly option={O.memoryInterval}>
                    <Segmented
                        value={String(debug.memoryIntervalMs)}
                        options={MEMORY_INTERVAL_CHOICES}
                        onChange={interval => void setDebugModuleState({ memoryIntervalMs: Number(interval) })}
                        disabled={!debug.available}
                    />
                </Row>
            </Reveal>
        </>
    );
};

/** 所有平台保留会话日志，车机不加载桌面文件与内存设置。 */
const DeveloperPage: React.FC = () => {
    const { t } = useTranslation();
    const { isDaylight } = useSettingsKitTheme();
    const capturing = useSyncExternalStore(subscribeToConsoleLog, isConsoleCaptureEnabled);
    const sessionPanel = <Row below={<ConsoleLogPanel isDaylight={isDaylight} className="rounded-lg bg-[var(--st-pv)]" listMaxHeightClass="max-h-[22rem]" />} />;

    return (
        <Group def={TOOLS} bare foot={t('options.consoleLogConvention')}>
            <Row option={O.sessionLog} hint={t('options.consoleLogCaptureDesc')}>
                <Toggle checked={capturing} onChange={setConsoleCaptureEnabled} />
            </Row>
            {isAndroidCar()
                ? <Reveal when={capturing}>{sessionPanel}</Reveal>
                : <DesktopDeveloperTools capturing={capturing} sessionPanel={sessionPanel} />}
        </Group>
    );
};

export default DeveloperPage;
