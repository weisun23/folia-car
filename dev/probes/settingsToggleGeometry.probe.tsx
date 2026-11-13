import React, { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Row, Toggle } from '../../src/components/modal/settings/kit';
import { settingsTokens, SettingsKitThemeContext } from '../../src/components/modal/settings/kit/kitTheme';
import { DEFAULT_THEME } from '../../src/services/baseThemes';
import type { ProbeDefinition } from './definition';

// 用真实车机开关验证放大字体及旧布局降级时的轨道、圆点与命中区，不启动原生播放。
const SettingsToggleGeometryProbe: React.FC = () => {
    const [ready, setReady] = useState(false);
    const [on, setOn] = useState(true);
    const [off, setOff] = useState(false);
    const [changes, setChanges] = useState(0);
    useEffect(() => {
        const native = Capacitor.isNativePlatform;
        const platform = Capacitor.getPlatform;
        Capacitor.isNativePlatform = () => true;
        Capacitor.getPlatform = () => 'android';
        setReady(true);
        return () => { Capacitor.isNativePlatform = native; Capacitor.getPlatform = platform; };
    }, []);
    const update = (set: (value: boolean) => void) => (value: boolean) => { set(value); setChanges(count => count + 1); };
    return <div className="st-window" data-probe-switch-changes={changes} style={{ ...settingsTokens(false, DEFAULT_THEME), '--text-primary': DEFAULT_THEME.primaryColor, padding: 24, color: DEFAULT_THEME.primaryColor, background: '#232327' } as React.CSSProperties}>
        <SettingsKitThemeContext.Provider value={{ isDaylight: false, theme: DEFAULT_THEME }}>
            {ready && <>
                <div data-probe-toggle="on"><Row label="开启"><Toggle checked={on} onChange={update(setOn)} /></Row></div>
                <div data-probe-toggle="off"><Row label="关闭"><Toggle checked={off} onChange={update(setOff)} /></Row></div>
                <div data-probe-toggle="disabled"><Row label="禁用"><Toggle checked disabled onChange={() => setChanges(count => count + 1)} /></Row></div>
            </>}
        </SettingsKitThemeContext.Provider>
    </div>;
};

export default { id: 'settingsToggleGeometry', title: '车机开关几何', description: '字体缩放、按钮非Grid布局与触摸外框', Component: SettingsToggleGeometryProbe } satisfies ProbeDefinition;
