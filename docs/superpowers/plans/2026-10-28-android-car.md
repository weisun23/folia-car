# Android 平板车机版实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 基于官方完整历史实现可构建的独立 Android APK，接入原生播放、大屏操作、自启恢复、缓存和现有主题能力。

**Architecture:** 保留官方 React 页面、Omni 音乐业务与歌词渲染。新增 Capacitor Android 容器和原生 Media3 播放服务，通过集中在 Android 目录的桥接代码接入既有音频元素与媒体控制契约。音乐接口使用官方所依赖的版本，在 APK 内适配执行，不默认连接第三方公共后端。

**Tech Stack:** 官方 React 19、TypeScript、Vite；Capacitor 8；Java 21；Android Media3；Vitest 与 Android JUnit。

**Spec:** `docs/car/requirements.md`

## Global Constraints

- 直接基于官方主仓库，保留完整提交历史，不以社区 Android 分支为底座。
- 用户无需部署服务器或填写音乐接口地址；账号权限和必要系统授权保留。
- 新增逻辑先写能够约束业务行为的测试，再实现；配置与生成文件按实际构建验证。
- 中文注释和参数化日志，保留上游注释和 LICENSE，改动集中且避免无关重构。
- 不提交密钥、Cookie、签名文件、本机路径或开发工具；不启用官方定时发布流程。
- 30 FPS、1GB 是首版默认目标；设置复用官方 store 和设置控件。
- AI 实时生成没有默认服务凭据时明确说明，保留预置主题及现有自定义服务入口，不能伪造成功。
- 不将真机、方向盘、来电、休眠验证写成自动化测试已通过。

## Review Focus

- 快速连续切歌后迟到的旧音频事件不能改变新歌曲的状态。
- 用户暂停后焦点恢复或重复唤醒不能重新播放。
- 后台状态下要能继续播完并进入下一首，页面重建能够重新连接现有播放。
- 拔出 U 盘、授权失效、失效播放地址和缓存空间不足要给出真实错误。
- 本机普通 Web 与 Electron 路径保持原有行为，Android 代码不能伪装整套 Electron 环境。

## Task 1: 官方基线与 Android 构建

**Files:** `README.md`、`README.car.md`、`package.json`、`package-lock.json`、`vite.config.ts`、`capacitor.config.ts`、`android/`。

- [x] 合并官方 `7a5f975e337e5ba13f55d72b5bc68983bf41c379`，保留原有需求文档及官方首页。
- [ ] 安装官方锁定依赖，记录基线测试及类型检查结果。
- [ ] 增加 Capacitor 构建脚本与 Android 工程；仅 Android 构建排除 PWA 自动更新和舞台／模组导出入口。
- [ ] 使用独立包名 `io.github.weisun23.foliacar`，不覆盖原 Folia；调试签名与正式签名明确区分。
- [ ] 验证 `npm run build:android` 和 `android/gradlew.bat assembleDebug`。

## Task 2: Android 原生播放与存储

**Files:** `android/app/src/main/java/io/github/weisun23/foliacar/` 与对应 `android/app/src/test/`；Manifest 和 Gradle 由主执行者集成。

**Interfaces:** Capacitor 插件 `FoliaCar`；`load({deckId, requestId, source, position, playWhenReady, loop})`、`play({deckId})`、`pause({deckId})`、`seek({deckId, position})`、`setVolume({volume, muted})`、`setLoop({loop})`、`getState()`、`setMetadata({title,artist,album,artwork})`、`getPreferences()`、`setPreferences({autoStart,showOnStart,autoResume})`、`getDeviceInfo()`、`pickDirectory()`、`scanDirectory({uri})`、`getCacheInfo()`、`clearCache()`。事件 `playbackState` 包含 `deckId,requestId,source,position,duration,buffered,playing,ended,error`；事件 `mediaAction` 包含 `action`。时间均为秒。

- [ ] 测试恢复策略：暂停不续播、重复唤醒不重复起播、旧请求不覆盖新请求。
- [ ] Media3 服务负责声音、音频焦点、媒体通知、缓存和状态持久化；无需 Activity 常驻。
- [ ] 使用有上限的文件缓存，清理时保护正在播放内容；本地 URI 不进入网络音频缓存。
- [ ] 使用系统目录选择器和持久授权；分批扫描目录，原生读取元数据，返回可存储的歌曲信息。
- [ ] 实现开机接收器、轻量恢复及系统限制下的真实结果，不制造永久保活。
- [ ] 用 JUnit 和 Android 编译验证。

## Task 3: APK 内在线音源

**Files:** `src/android/online/`、必要的 `dev/android/` 构建入口、三家现有 transport 的 Android 分支、`test/unit/android/onlineMusic.test.ts`。

**Interfaces:** 提供 Android 环境下可调用的请求函数，保持各 provider 原有返回和错误形状；官方 Omni API 不变。Capacitor 原生 HTTP 提供设备网络请求，新增依赖须向主执行者报告并由其统一管理。

- [ ] 先核验官方 npm 包及其运行时依赖，选取可在 APK 内使用的最小执行方案。
- [ ] 为路由参数、登录 Cookie、成功响应和错误传播编写测试；不将 mock 成功当作平台实测。
- [ ] 沿现有 transport 接入，覆盖首版可用音源的搜索、登录、歌单、播放和歌词链路。
- [ ] 禁止暗接公共 API 服务、吞掉错误或编造空歌单；桌面独有音源保留明确能力提示。
- [ ] 运行音源相关单元测试，独立探测无需用户账号的真实搜索／歌词接口。

## Task 4: 复用官方播放与本地曲库

**Files:** `src/android/nativeBridge.ts`、`nativeAudio.ts`、`installAndroid.ts`、`localLibrary.ts`；既有音频 deck 注册、媒体会话、音频分析和本地音乐的少量接入点。

- [ ] 测试旧源事件丢弃、播放／暂停／跳转、切歌、销毁及重连；原生时钟用 MotionValue，不高频写 React state。
- [ ] 在既有音频元素契约处接入原生服务，禁用 Android 不支持的双 deck 混音和 WebAudio 分析。
- [ ] 对接现有媒体控制回调和元数据；后台下一首继续沿官方队列流程。
- [ ] 原生歌曲映射到官方 LocalSong，保存到现有库；本地播放直接使用 content URI。
- [ ] 保留普通 Web／Electron 路径，运行受影响的现有测试和类型检查。

## Task 5: 大屏 UI、设置与性能默认值

**Files:** `src/android/car.css`、`CarSettingsGroup.tsx`、Android 偏好；现有 General 设置页、设置命令、三份语言文件、FPS 工具与相邻测试。

- [ ] 为首次默认值和偏好恢复编写测试；支持 30 FPS 且保持上游旧值兼容。
- [ ] 用既有设置 kit 提供自启、启动显示、续播、缓存信息和诊断入口，复用官方自动播放／媒体缓存开关。
- [ ] 样式按 Android 根标记限定，适配触控、横竖屏、分屏和系统边距；保留官方视觉语言。
- [ ] 页面不可见时暂停绘制，恢复后以原生播放进度校准；不暂停音频。
- [ ] 复用主题缓存和 AI 配置，不自动生成，不引入默认付费服务。
- [ ] 类型检查、单元测试、浏览器桌面及平板尺寸人工检查。

## Task 6: 集成验收与交付

**Files:** `README.car.md`、`docs/car/implementation-status.md`、`docs/car/requirements.md`，及验证产生的必要修复。

- [ ] 运行受影响测试、类型检查、Android 网页构建、Android JUnit 和 APK 编译，保留真实结果。
- [ ] 独立审查桥接生命周期、请求安全、缓存清理及上游兼容性；修复重要问题后重跑必要检查。
- [ ] 提供 APK、SHA256 和构建说明，明确调试包与正式包、自动化结果与实车待验收项。
- [ ] 更新功能状态，不勾选没有证据的实车验收；开发分支提交保留，未经要求不合并 main 或发布 Release。
