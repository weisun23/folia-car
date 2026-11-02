import React from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import '../../src/android/car.css';
import '../../src/i18n/config';
import probe from '../probes/androidWallPerf.probe';

// 独立入口避免加载全部 gallery 探针，让前后测量的预热成本保持一致。
createRoot(document.getElementById('root')!).render(<React.StrictMode><probe.Component /></React.StrictMode>);
