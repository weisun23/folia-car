import { defineConfig } from '@playwright/test';

// 只复用4184单探针与一个浏览器，不启动gallery或额外Vite。
export default defineConfig({
    testDir: '../component',
    testMatch: 'androidLibraryWall.spec.ts',
    outputDir: '../../release/qa/car15/native-surface-browser',
    workers: 1,
    timeout: 60000,
    reporter: 'line',
    use: { baseURL: 'http://127.0.0.1:4184', viewport: { width: 1024, height: 600 }, serviceWorkers: 'block', launchOptions: { executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' } },
});
