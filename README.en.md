# Folia 平板车机版

基于 [Folia 官方仓库](https://github.com/chthollyphile/folia-major) 的 Android 适配，优先面向比亚迪驱逐舰05。保留官方历史、许可证与 upstream，日常仅使用 main。

安装、构建和平台边界见 [车机说明](README.car.md)，前次兼容修复见 [car.11记录](docs/car/car11-validation-2026-11-01.md)。car.11修正旧核样式透明、API兼容、窗口／触控／返回及手机短窗布局，减少隐藏画面绘制；保留官方样式、Android AI、后台、缓存与媒体键。

car.12将Android设置改为占满内容区的页面，保留音乐与浏览位置；恢复四向封面墙作为默认，可在“设置→显示→高级显示设置→主页与歌单→默认浏览方式”改为纵向网格，立即生效并在本机记住。保留缓存与视口加载，旧核方封面和目录返回已补兼容。验证与限制见 [car.12记录](docs/car/car12-settings-wall-2026-11-01.md)。

car.13修复OPFS封面格式误判导致反复下载，以及进入播放页后卸载列表造成返回重建；隐藏列表暂停绘制／新封面排队，保留位置和已加载图片。增加原生唤醒单次重绘，模拟器分钟级恢复通过，但小米14白屏原症状尚未复现，仍需真机确认。范围、真实请求计数与限制见 [car.13记录](docs/car/car13-phone-regression-2026-11-01.md)。

本轮安装包：[car.13 Release](https://github.com/weisun23/folia-car/releases/tag/v0.7.23-car.13)，提供APK与SHA256，原测试签名可覆盖安装。

旧 car.2～car.7 发行附件已校验归档后删除，源代码标签保留；car.8 留作对照，详见 [归档记录](docs/car/release-archive-2026-10-31.md)。下载私有发行附件需要有权限的 GitHub 账号。

源码精简不等于实车性能保证；真实账号、会员、方向盘、休眠和长期运行仍按记录验收。上游更新需要保留有意删除的功能并重新测试，不承诺自动无冲突同步。

[AGPL-3.0](LICENSE) · [贡献者](CONTRIBUTORS.md)
