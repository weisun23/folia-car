import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// 使用当前开发者的 JDK/SDK 构建，不向安装包写入本机路径或签名凭据。
const root = fileURLToPath(new URL('../../', import.meta.url));
const windows = process.platform === 'win32';
const run = (command, args, cwd) => {
    const result = spawnSync(command, args, { cwd, stdio: 'inherit', env: process.env });
    if (result.error) throw result.error;
    if (result.status !== 0) process.exit(result.status ?? 1);
};
run(windows ? 'cmd.exe' : 'npm', windows ? ['/d', '/s', '/c', 'npm run build:android'] : ['run', 'build:android'], root);
run(windows ? 'cmd.exe' : './gradlew', windows ? ['/d', '/s', '/c', 'gradlew.bat assembleDebug testDebugUnitTest'] : ['assembleDebug', 'testDebugUnitTest'], `${root}/android`);
