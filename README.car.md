# 安装、使用与构建

[返回首页](README.md) · [版本记录](docs/car/README.md) · [反馈问题](https://github.com/weisun23/folia-car/issues/new/choose)

## 安装与更新

到 [版本页](https://github.com/weisun23/folia-car/releases) 选择带有 `car` 标记的 APK。当前提供开发签名测试包。已安装本站上一版时，直接打开新版安装包即可尝试覆盖更新。自行构建的 APK 使用本机签名，签名不同会导致覆盖失败，卸载前请先备份。

- **开始听歌**　选择左侧或底部的平台图标，使用平台支持的方式登录。播放控制靠近左舵驾驶侧，进入播放详情后可点按空白处唤回控制栏。
- **启动行为**　在「设置 → 车机与诊断」分别管理开机自启与打开软件自动播放。开启后者，主动重新打开应用时会尝试播放上次的歌曲，即使上次已暂停。系统重建页面时不强制起播。
- **歌词**　在「显示与主题」勾选随机候选。轻量、中等、高开销三组共 18 种，至少保留一种。随机总开关独立控制是否每曲切换样式。性能分级基于默认效果，设备、歌词长度和背景会影响实际帧率。
- **缓存**　音频缓存初始预算为 1 GiB。在「账号与服务」按来源查看和清理缓存，在「缓存与存储」备份设置。设置备份不替代本地音频和平台账号的备份。
- **主题**　无需密钥即可使用封面取色和内置主题。AI 配色可选，使用时先确认请求目标、模型及服务方的数据政策，不要在反馈中粘贴密钥。

## 应用内更新

从 car.38 开始支持。car.37 及更早版本请先手动安装 [car.38](https://github.com/weisun23/folia-car/releases/tag/v0.7.23-car.38) 或更高版本。使用本仓库的 APK 且签名相同，通常可以直接覆盖，不必先卸载。

1. 停车后进入「设置 → 车机与诊断 → 应用更新」，点「检查更新」。应用启动和打开设置时不会自动检查，也不会弹窗。
2. 检查会访问本仓库的 GitHub 公开发布列表，包括标记为测试版的车机包。确认版本和大小后点「下载更新」。安装包保存在应用私有缓存中。
3. 校验通过后点「安装更新」。Android 8 及以上系统可能要求允许此来源安装应用，授权返回后再点一次「安装更新」，最后由系统安装器确认。

检查和下载需要设备能访问 GitHub 及其发布附件服务。网络失败可手动重试，也可从发布页下载并传到设备。部分车机限制第三方安装，请遵循设备的安装策略。自编译、不同签名或版本不匹配的包无法通过应用内升级。安装会中断播放并可能重启应用。

## 平台与设备

最低安装声明为 Android 7.0（API 24），网页构建目标为 Chromium 74。部分特效依赖 GPU 与 WebView 能力。旧车机推荐从「流畅」或「均衡」开始，在停车时进行性能检测。系统是否允许自启、后台保活和方向盘控制取决于具体设备。

| 来源 | 适配范围和限制 |
| --- | --- |
| QQ 音乐、网易云音乐、酷狗音乐 | 按平台能力提供搜索、账号、歌单和播放。QQ 会话在有效窗口内尝试续期，过期或撤销后需重新登录 |
| 汽水音乐、波点音乐 | 使用车机版现有适配。汽水使用车机通道，移动端权益、可见歌曲和排序可能不同 |
| 本地音乐、Navidrome | 授权目录或填写自己的 Navidrome 服务信息。目录失效、外接设备拔出或服务器离线会影响读取 |
| YouTube Music | 公开目录及官方前台播放器，完整播放仍需设备验证 |
| Spotify | 尚未配置本项目的 Client ID，暂不提供可用的授权入口 |

应用不能替用户获得会员、版权或设备授权。接口变更可能导致部分功能暂时不可用。遇到问题请参考 [反馈与隐私](SECURITY.md)。

## 本地构建

准备 Node.js 24、npm、完整 JDK 21、Android SDK Platform 36 和 Build Tools 36.0.0。确保 `JAVA_HOME`、`ANDROID_HOME` 指向本机安装目录。依赖从 npm 和 GitHub 获取，Gradle 另需访问 Android 与 Maven 仓库。

```sh
git clone https://github.com/weisun23/folia-car.git
cd folia-car
npm ci --ignore-scripts
npm run android:apk
```

如果 npm 官方源连接超时或报 `ECONNRESET`，可以在项目根目录用下面的命令替代安装依赖这一步，再运行 `npm run android:apk`。镜像设置只对本次命令生效，GitHub 上的酷狗依赖仍需要直连 GitHub。

```sh
npm ci --ignore-scripts --registry=https://registry.npmmirror.com/ --replace-registry-host=registry.npmjs.org
```

如果遇到 `EALLOWREMOTE`，请确认克隆时保留了项目根目录的 `.npmrc`，并在同一目录运行命令。锁文件包含两个来源的 npm 包地址，项目通过 [replace-registry-host](https://docs.npmjs.com/cli/v11/using-npm/config/#replace-registry-host) 统一解析，保留原有版本和完整性校验。

默认输出为 `android/app/build/outputs/apk/debug/app-debug.apk`。请保管好自己的签名文件，重新安装开发环境后生成的新签名可能无法覆盖旧安装。

| 命令 | 用途 |
| --- | --- |
| `npm run typecheck` | TypeScript 类型检查 |
| `npm run test:unit -- test/unit/settings/carRandomStyles.test.ts` | 随机样式开关、持久化和最少保留一项的回归测试 |
| `npm run build:android` | 构建 Android 网页资源并同步到 Capacitor |
| `npm run android:apk` | 同步网页资源，执行 Android 单元测试并构建 Debug APK |

## 源码与上游同步

| 路径 | 内容 |
| --- | --- |
| `android/app/src/main/` | 原生播放服务、网络、缓存、媒体键和应用生命周期 |
| `src/android/` | 车机界面、原生桥接和平台接入 |
| `src/components/visualizer/` | 歌词、背景和随机样式 |
| `src/components/modal/settings/` | 设置页及共享控件 |
| `dev/android/` | Android 构建与旧内核兼容处理 |
| `test/`、`android/app/src/test/` | 网页与原生测试 |

本项目以 [Folia 0.7.23 基线](https://github.com/chthollyphile/folia-major/commit/7a5f975e337e5ba13f55d72b5bc68983bf41c379) 为起点，日常使用 `main`。在新克隆的仓库可按下列步骤查看上游差异。已经配置 `upstream` 时跳过第一行。

```sh
git remote add upstream https://github.com/chthollyphile/folia-major.git
git fetch upstream main
git log --oneline HEAD..upstream/main
```

按功能评估上游改动。同步歌词样式、平台或播放逻辑时，保留 Android 专用适配，复测横竖屏、返回行为和旧内核。桌面快捷键、桌面壁纸、录制和模组等功能不在车机版维护范围。
