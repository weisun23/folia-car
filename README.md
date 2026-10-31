# Folia 平板车机版

基于 [Folia 官方项目](https://github.com/chthollyphile/folia-major) 的 Android 平板／车机适配，优先面向比亚迪驱逐舰05。保留官方提交历史、许可证和 `upstream`，日常仅使用 `main`。

[安装与功能说明](README.car.md) · [需求记录](docs/car/requirements.md) · [car.5 网络与触控修复](docs/car/car5-feedback-2026-10-30.md)

## 当前版本

car.9 增加固定播放／收藏／搜索／本地／设置入口，播放控制常驻、歌单默认列表，设置合并为五类；实际删除教程、社区入口、歌词导出、HiFi／mpv 和模组系统。保留 car.8 搜索与起播修复、AI 配色主题及核心音乐能力。实现与验收见 [car.9 记录](docs/car/car9-operation-2026-10-31.md)。

本轮测试安装包：[car.9](https://github.com/weisun23/folia-car/releases/tag/v0.7.23-car.9)，包校验与验证边界见 [car.9 记录](docs/car/car9-operation-2026-10-31.md)。car.8 保留为对照版本；car.2～car.7 已核验归档并删除发行页，Git 标签保留，见 [归档记录](docs/car/release-archive-2026-10-31.md)。

## 保留的车机功能

- 在线平台、账号与收藏、本地音乐和 Navidrome。
- 原生后台播放、队列、媒体键、缓存与车机启动设置。
- 歌词、内置及保存主题、主题配置导入导出。
- 触控曲库、菜单、横竖屏和通用输入／IME。

平台实际能力、会员权限和实车限制以验证记录为准；Spotify Client ID 与 YouTube 实播仍有既有待验收项，不宣称七个平台全部可播。

car.7 记录的两处搜索和起播问题已在 car.8 修复，并通过模拟器实际操作验证；实车仍待验收。

## 已移除的电脑专用功能

- 全局／自定义／执行模式快捷键、录键设置和专用键位帮助。
- 桌面壁纸、托盘／任务栏、置顶与点击穿透辅助。
- Discord 播放状态、桌面自动更新及独占硬件／后台监测。
- OBS 浏览器源、对外歌词 API、外部舞台客户端和远控窗口。
- 桌面录制、透明视频导出与专用导出 IPC。
- 桌面 HiFi／mpv、模组系统和独占依赖，以及教程／社区入口与歌词导出。

歌词内部渲染“舞台”、通用输入处理、外观导入导出及音乐协议仍有共用代码，按调用关系保留必要部分。源文件行数减少不等于实车帧率证明。

## 开发与同步

构建要求 Node.js 24、完整 JDK 21、Android SDK Platform 36／Build Tools 36.0.0，详见 [本地构建](README.car.md#本地构建)。不提交账号票据、私钥、本机 SDK 路径或正式签名密钥。

本仓库 `origin` 为私有车机仓库，`upstream` 指向官方。合并官方更新时需要保留上述源码删除并重新验证，不能承诺无冲突自动同步；官方原始说明可在上游仓库及本地历史中查看。

遵循原项目 [AGPL-3.0 许可证](LICENSE)，保留来源与作者署名；贡献者见 [CONTRIBUTORS.md](CONTRIBUTORS.md)。
