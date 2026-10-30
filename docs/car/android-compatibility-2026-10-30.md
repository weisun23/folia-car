# car.4 旧内核兼容与平台接入记录

本轮针对 2022 款驱逐舰05 120km 的 Logo 停留反馈，修复开发机能够复现的启动、运行时和布局问题。尚未取得实车 Android／WebView 版本与日志，不能认定实车与模拟器同因，也不能把模拟器结果当作实车验收。

## 修复内容

- Android 独立使用 Chrome 74 编译目标，在业务加载前补标准 API、中文分词和经典 Worker；普通 Web／Electron 保留原构建路径。
- 补 `Animation.finished`，保持真实结束、取消、立即重播与迟到事件隔离；缺少动画枚举时让封面交接自然完成。
- 修复旧 CSS 视口单位、独立变换、动态颜色与 Tailwind `@property` 初值；播放条保留居中和视口宽度上限。默认 Classic 歌词补内联字号计算，横竖屏分别实测 72px／43.2px。
- Android 新挂载歌词直接读取已有播放位置，修复慢帧或暂停跳转后一直等待下一次时钟事件的透明首帧。
- WebGL2 不可用时，相关 Paper 背景使用静态回退；原生自动播放不再等待歌词请求结束，仍保留暂停、旧来源和播放意图校验。
- 保留原生启动看门狗与设备诊断，不依靠隐藏异常或延长单元测试超时使检查通过。

## 平台能力与验收边界

| 平台 | 本轮状态 | 实际验证／限制 |
| --- | --- | --- |
| 网易、QQ、酷狗 | 保留既有 APK 协议与 Omni 通道 | 相关回归通过；不把匿名接口成功等同于真实账号或会员播放通过 |
| 汽水 | 新增 Android 私有协议宿主，复用锁定的 0.2.2 包 | 模拟器内匿名搜索、二维码签发、生成和取消成功；真实扫码、私人曲库及会员音频未验收；不把加密受保护音频伪装成可播放地址 |
| 波点 | 新增同一私有宿主中的独立适配，复用 0.1.2 包 | 模拟器内搜索、二维码生成及取消成功；真实保留 GET JSON 正文、gzip 与重复响应头；匿名音频返回无权限时保留真实错误 |
| YouTube Music | 公共目录与官方前台 IFrame 播放方式已接入 | 实际打开官方播放器并加载视频标题、时长，视频停留在缓冲、未实播；退出后停止并可返回 Media3 已验证。不做 Google 嵌入式账号登录、私人歌单或独立后台音频 |
| Spotify | 按用户决定暂缓 | 尚无本项目 Client ID；未添加虚假的可用授权入口，也不使用 Spotify 自有桌面 Client ID |
| Navidrome | 保留原通道 | 官方公开只读 demo 的登录、目录、搜索、Range 和原生 HTTPS 实播已验证；没有向公共服务写入数据 |
| 本地音乐 | 保留系统目录授权、Media3 与同名歌词 | 实际导入目录、触控播放、进度、自然切歌及覆盖安装保留目录通过；后台与旋转补充验证通过 |

汽水和波点仅在需要时分配私有 WebView，根页面不能读取会话、签名私钥或票据。会话使用 Android Keystore／AES-GCM 保存，无明文回退；退出登录后迟到的搜索、二维码或确认结果不能恢复旧会话。YouTube 官方页面不挂接应用的 JavascriptInterface，退出前台即销毁视频，不根据打开 Activity 的意图伪造播放状态。

## 设备验证

| 环境 | 结果 |
| --- | --- |
| Android 10 / WebView 74.0.3729.185 | 已修复 car.2 的入口语法失败；进入页面、动画能力、目录切换、原生桥及超过 30 秒看门狗检查通过，但有下述模拟器 GPU 条件 |
| Android 14 / WebView 113.0.5672.136 | 最终 APK 原始内核复测通过：界面、动画、目录切换、播放条位置、原生桥及看门狗期限后仍正常；无 GPU 参数、无脚本异常 |
| 2022 驱逐舰05 120km 实车 | 未验收；实际内核、厂商后台策略、方向盘、导航播报、休眠与 U 盘仍需设备验证 |

**WebView 74 的测试限制：** 本机隔离模拟器在原生字形栅格化中出现 `Invalid font buffer`、`Unknown mask format`，随后 `Chrome_InProcGp` 线程 SIGABRT。关闭该模拟器 GPU 栅格化后，才能继续完整交互验证。因此不宣称原始 GPU 路径稳定，也没有把此调试参数写入 APK 或推广为实车设置。该问题与已修复的 JS 入口、API 和 CSS 缺失分别记录。

**冷启动观察：** API 34 首次冷启在固定第 7 秒检查时尚未挂载，并记录一次 Capacitor 安全区 CSS 注入时节点为空的日志，随后页面正常进入。验收脚本改为在产品原有 30 秒看门狗期限内观察并保留过程，未过滤错误。复测首次探针约在启动后 14.1 秒看到已渲染界面（包含脚本等待与调试连接开销，不作为纯启动耗时），该轮错误数组为空；首次冷启动日志保留为后续观察项。

复现命令（只针对本项目隔离 AVD，脚本会核对名称）：

```powershell
$env:ANDROID_HOME='C:/Android/Sdk'
node test/manual/androidCompatibility.mjs --apk release/Folia-Car-0.7.23-car.4-debug.apk --serial emulator-5568
node test/manual/androidCompatibility.mjs --apk release/Folia-Car-0.7.23-car.4-debug.apk --serial emulator-5570
```

旧模拟器使用的调试文件为 `/data/local/tmp/webview-command-line`，内容 `_ --disable-gpu-rasterization`。脚本只记录它，不自动安装补丁或静默改变内核。测试报告保留 `webviewFlags`，不能把带参数的结果标为原始环境通过。

## 开发检查

- TypeScript 检查通过。平台、运行时及架构专项 597 项通过；后续布局／预览回归 132 项、歌词首帧与居中回归 8 项分别通过，存在覆盖重叠，不相加为新增测试总量。
- 全量前端测试一次记录为 13,330 通过、3 失败、8 跳过。语言键与 CJS 闭包识别两处集成问题已修复并由专项重新验证。剩余符号链接 `EPERM` 与此前纯官方代码在 Windows 上复现的问题一致；未跳过该用例、删除校验或放宽超时。
- Android 编译、32 项原生单元测试与应用 lint 通过，应用 lint 错误为 0。传输除 JVM 测试外，还在 SDK 29 执行 GET 正文、gzip、重复头及 TLS 拒绝测试；HTTP 依赖固定为已实际运行的版本。
- 最终应用源码对应的 `npm run build` 普通网页构建通过；Android 独立构建与资源同步也通过。
- 安装包完成后再复制、验签及计算 SHA256，开发签名延续 car.2／car.3。精确构建身份、文件校验和最终发行链接在交付段记录。

本地原始证据位于被 Git 忽略的 `release/qa/2026-10-30/`、`release/qa/compatibility/`，不会上传二维码、账号票据或完整会话。历史的 [car.2 测试](android-e2e-results-2026-10-29.md) 和 [car.3 诊断说明](startup-diagnostics-2026-10-30.md) 保留为对应版本的记录。

## 安装包身份

- 文件 `Folia-Car-0.7.23-car.4-debug.apk`，23,243,633 字节，versionCode 4；包名仍为 `io.github.weisun23.foliacar`。
- 构建源码 `e999036cbb180a2ce03057c7bddc1b55fcb48248`；随后仅更新交付文档与验收脚本，不改变包内代码。
- SHA256：`070632806382d4a1c0a445fb66e94a33dc74fff327a0b9f775a5be704e58ec3c`。
- APK v2 验签通过；开发证书 SHA256 仍为 `c43707afef73a728587ae48aed05a1ace79ee20c0e4493e4d316527aca921aac`，可覆盖安装此前同签名测试包。
- minSdk 24、targetSdk 36 是构建声明，实际验证范围以上表为准，不代表所有 Android 7 设备或所有车机都已支持。
- 私有仓库发行入口：[v0.7.23-car.4](https://github.com/weisun23/folia-car/releases/tag/v0.7.23-car.4)，下载 APK 与同名 SHA256 文件即可；Spotify 继续按用户决定暂缓。
