# Folia 平板车机版

基于 [Folia 官方仓库](https://github.com/chthollyphile/folia-major) 的 Android 适配，优先面向比亚迪驱逐舰05。保留官方历史、许可证与 upstream，日常仅使用 main。

安装、构建和平台边界见 [车机说明](README.car.md)，本轮功能与验证见 [car.9 记录](docs/car/car9-operation-2026-10-31.md)。car.9 增加固定五入口、常驻播放栏、默认歌曲列表与五类设置，实际删除 HiFi／mpv、模组、教程、社区入口和歌词导出；保留 AI 配色、普通歌词、账号收藏、原生后台播放、缓存与媒体键。

本轮安装包：[car.9 Release](https://github.com/weisun23/folia-car/releases/tag/v0.7.23-car.9)，提供 APK 与 SHA256，保持原测试签名以便覆盖安装。

旧 car.2～car.7 发行附件已校验归档后删除，源代码标签保留；car.8 留作对照，详见 [归档记录](docs/car/release-archive-2026-10-31.md)。下载私有发行附件需要有权限的 GitHub 账号。

源码精简不等于实车性能保证；真实账号、会员、方向盘、休眠和长期运行仍按记录验收。上游更新需要保留有意删除的功能并重新测试，不承诺自动无冲突同步。

[AGPL-3.0](LICENSE) · [贡献者](CONTRIBUTORS.md)
