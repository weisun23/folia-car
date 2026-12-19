# Folia 平板车机版

基于 [Folia](https://github.com/chthollyphile/folia-major) 的非官方 Android 音乐播放器，针对比亚迪驱逐舰 05 的 DiLink 大屏优化，支持横竖屏切换，也可在平板和手机上使用。车机版问题请反馈到本仓库。

**[下载 car.38 测试版](https://github.com/weisun23/folia-car/releases/tag/v0.7.23-car.38)** · [使用与构建](README.car.md) · [版本记录](docs/car/README.md) · [反馈问题](https://github.com/weisun23/folia-car/issues/new/choose)

![车机横屏下按性能分组的随机歌词样式，整张卡片都可以点选](docs/car/images/lyric-styles.png)

## 开始使用

1. 从上方版本页下载 `.apk` 文件。car.37 及更早版本需手动覆盖安装一次。此后可在 **设置 → 车机与诊断 → 应用更新** 中手动检查、下载并安装新版。[更新说明](README.car.md#应用内更新)
2. 选择音乐平台并按需登录，或授权读取本地音乐目录。使用内置在线平台无需自行搭建接口服务。Navidrome 和 AI 配色需要各自的服务配置。
3. 旧设备可先用默认的 30 帧和轻量歌词。在 **设置 → 显示与主题** 中勾选参与随机的样式，关闭一组后仍可手动选择其中的样式。

## 车机上能做什么

| 场景 | 功能 |
| --- | --- |
| 听歌 | 驾驶侧播放控制、后台播放、媒体键、队列、断点恢复和可选的启动播放 |
| 找歌 | 分类搜索、平台歌单、跨平台聚合歌单、歌单内搜索、本地曲库和 Navidrome |
| 看歌词 | 18 种内置样式，按性能分组，支持逐字歌词、封面取色和可选 AI 配色 |
| 调整性能 | 歌曲列表或四向封面墙、封面并发数、帧率档位、按来源清缓存和设置备份 |

支持范围以 [平台与设备说明](README.car.md#平台与设备) 为准。账号、地区、版权和终端授权都会影响可播放内容。

## 参与开发

- [本地构建](README.car.md#本地构建) · [源码位置与上游同步](README.car.md#源码与上游同步) · [贡献指南](CONTRIBUTING.md)
- [本轮改动与验证](docs/car/car38-update.md) · [历史版本](docs/car/README.md) · [反馈隐私提示](SECURITY.md)

基于 [chthollyphile/folia-major](https://github.com/chthollyphile/folia-major) 修改，保留上游提交历史和 [贡献者署名](CONTRIBUTORS.md)。项目使用 [GNU AGPL v3](LICENSE)，第三方依赖与素材保留各自的许可。音乐及歌词等内容的权利归相应权利人所有。
