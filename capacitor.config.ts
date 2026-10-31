import type { CapacitorConfig } from '@capacitor/cli';

// 网页资源随安装包分发，音乐请求走设备原生网络，不依赖远程网页或公共中转后端。
const config: CapacitorConfig = {
    appId: 'io.github.weisun23.foliacar',
    appName: 'Folia 车机版',
    webDir: 'dist-android',
    backgroundColor: '#09090b',
    // Capacitor 调试日志会打印插件参数；音乐请求含登录态，因此关闭这层原始报文日志。
    loggingBehavior: 'none',
    server: { androidScheme: 'https', hostname: 'localhost' },
    android: { allowMixedContent: true },
    // 使用框架的原生安全区处理；页面只读 env，不需要在 HTML 节点出现前注入额外 CSS 变量。
    plugins: { CapacitorHttp: { enabled: true }, SystemBars: { insetsHandling: 'native' } },
};

export default config;
