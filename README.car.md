# Folia 平板车机版

基于 [Folia 官方主仓库](https://github.com/chthollyphile/folia-major) 规划的 Android 平板与比亚迪 DiLink 车机适配项目，优先面向驱逐舰05 120km 车型。

目标是安装一个 APK 后即可听歌，无需用户部署服务器或填写音乐接口地址；保留官方歌词、主题和核心音乐功能，并持续合并官方更新。

## 功能记录

完整范围、建议默认值、待验证事项和验收清单见 [平板车机版功能需求](docs/car/requirements.md)。

- 大屏触控、横竖屏旋转、分屏，以及简洁播放和沉浸歌词模式。
- 在线与本地音乐、后台播放、方向盘媒体控制和导航音频焦点处理。
- 开机自启、休眠恢复、可控自动续播和播放进度记忆。
- 有容量上限的歌曲、歌词、封面和主题缓存。
- AI 主题生成与复用，以及车机性能限制。
- 精简无用功能、升级数据保留、脱敏诊断和上游同步。

## 当前状态

本轮为 `0.7.23-car.9` 功能测试版，保留官方完整历史和独立包名 `io.github.weisun23.foliacar`。固定五个常用入口、播放栏常驻、歌单默认列表，设置收拢为账号／播放／显示／缓存／车机；删除 HiFi／mpv、模组、教程、社区入口和歌词导出。保留 car.8 搜索与起播修复、AI 配色、各平台及核心音乐能力。实现与验证见 [car.9 记录](docs/car/car9-operation-2026-10-31.md)。

实现与验证边界见 [首版实现状态](docs/car/implementation-status.md)。车机实测、真实账号登录和会员播放仍待验收；实时 AI 生成等待确定服务及额度，当前可使用预置和已保存主题。

car.7 补测确认的搜索覆盖层缺失、暂停／结束后重新选歌只加载不播放，已在 car.8 修复，并实际验证搜索结果与恢复后起播／下一首。

汽水已通过实际匿名音频解析与 Native Media3 解码／进度验证；真实扫码、会员权限和实车仍待验收。波点的匿名搜索和二维码通道保留。QQ 已补齐新版 SDK 网络通路，真实账号播放未在开发机验收。汽水特定在线收藏封面尚未复现，不宣称全部修复。YouTube 前台视频实播、Spotify Client ID 的原有限制保留。

早期网络、封面和触控修复见 [car.5 记录](docs/car/car5-feedback-2026-10-30.md)。本轮安装包与验证以 car.9 记录为准；旧内核兼容与模拟器 GPU 条件的经过仍见 [car.4 记录](docs/car/android-compatibility-2026-10-30.md)，不能视为实车已通过。实际车机内核及厂商策略仍待验收；历史测试记录保留。

## 安装与使用

本轮安装包见 [car.9 Release](https://github.com/weisun23/folia-car/releases/tag/v0.7.23-car.9)，保留 [car.8](https://github.com/weisun23/folia-car/releases/tag/v0.7.23-car.8) 作对照。仓库为私有，下载需要有权限的 GitHub 账号；附件提供 APK 和 SHA256，原测试签名一致，可覆盖安装。car.2～car.7 已完成本地校验归档并删除远程发行页，源代码标签保留，见 [旧版本归档记录](docs/car/release-archive-2026-10-31.md)。

car.4 保留原生启动诊断：若仍无法启动，可在诊断页读取实际 Android／WebView 信息。不要把尚未取得的实车信息推定为模拟器版本。

本地交付文件仍位于 `release/`，APK 使用开发测试签名。安装后无需设置音乐后端，首次按需选择音乐目录或登录音乐平台；兼容范围和已知问题以发行说明及上述实测记录为准。

车机启动、自动续播、音频缓存和设备信息位于“设置 → 车机”；缓存清理位于“设置 → 缓存”。细碎外观参数放在“显示 → 高级显示设置”。旧设置命令与锚点继续映射到新分类。自启与后台权限由系统决定，开机和休眠唤醒分别验收。音频缓存预算为 1GiB，封面、歌词与主题沿用官方缓存体系。

最低构建声明为 Android 7.0（API 24），Android 前端目标为 Chrome 74；它们不代表所有旧设备均已支持。实际范围及模拟器 GPU 限制以上述验证记录为准；普通 Web 和 Electron 保留官方构建路径。

## 本地构建

需要 Node.js 24、完整 JDK 21（包含 `javac`、`jlink`）、Android SDK Platform 36 和 Build Tools 36.0.0。开发环境配置不属于 APK 用户的使用步骤。

```powershell
npm ci --ignore-scripts
# 仅对当前终端设置本机 JDK 和 SDK 路径。
$env:JAVA_HOME='C:/Java/jdk-21'
$env:ANDROID_HOME='C:/Android/Sdk'
npm run android:apk
```

`npm run build:android` 构建网页并同步 Android 资源；`npm run android:apk` 再执行 Android 单元测试与 Debug APK 打包。安装包默认输出到 `android/app/build/outputs/apk/debug/app-debug.apk`。正式签名密钥不入库，后续稳定版需确定固定签名方案。

## 同步官方

官方基线为 `7a5f975e337e5ba13f55d72b5bc68983bf41c379`（0.7.23），`upstream` 指向官方主仓库。Android 代码集中在 `src/android/`、`dev/android/` 和 `android/`，现有播放、Omni 和曲库只保留必要接入点。合并官方稳定更新后，先验证类型、相关测试、Android 网页构建及 APK 编译，再提供新包。

## 仓库约定

- 日常开发统一使用 `main` 主分支，项目集中在一个完整仓库目录；不长期保留额外开发分支或对照工作目录。
- 本私有仓库作为 `origin`，Folia 官方仓库作为 `upstream`。
- Android 适配集中维护，尽量复用官方组件、业务和歌词实现，避免无关重构。
- 导入源码时保留官方许可证与来源说明，不修改或移除上游版权信息。
- 不提交 Cookie、Token、AI 密钥、用户数据或正式签名密钥。
- 当前使用本地构建，车机分支不保留上游桌面发布、Docker 发布、自动分诊等 GitHub Actions 配置。本地构建和测试脚本保留；官方提交历史与 `upstream` 保留。
- 仓库 Actions 保持关闭；代码地图可按需运行 `npm run codemap`。后续需要 GitHub 自动构建 APK 时，再单独配置 Android 工作流。
