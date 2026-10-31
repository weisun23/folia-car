import React from 'react';
import type { SettingsOptionDef } from '../kit';
import GeneralPage, { OPTIONS as GENERAL_OPTIONS } from './GeneralPage';
import DeveloperPage, { OPTIONS as DEVELOPER_OPTIONS } from './DeveloperPage';

// 车机页聚合现有语言、启动、设备诊断与运行日志，保留原有存储和原生操作。
export const OPTIONS: SettingsOptionDef[] = [...GENERAL_OPTIONS, ...DEVELOPER_OPTIONS];
const CarPage: React.FC = () => <><GeneralPage /><DeveloperPage /></>;
export default CarPage;
