# car.10 实车反馈实施计划

> 执行按superpowers:executing-plans／独占文件并行任务推进；用户本轮已给出具体交互要求并明确选择全部恢复样式。

**目标：** 修正返回和页面抢占、统一车机布局／控件、实现缓存纵向图库与沉浸播放、接通AI及官方样式选择。
**结构：** 复用现有导航、store、播放、Omni、设置kit、原生加密及react-window；Android局部接入，不新增通用框架。单一main，不创建分支或worktree。
**技术：** React／TypeScript、Capacitor8、AndroidX、Media3、官方样式原锁版本。
**需求：** `docs/car/car10-feedback-2026-10-31.md`。

## 文件边界

- 返回：`MainActivity.java`、`android/backNavigation.ts`、`installAndroid.ts`与对应测试；Root接App状态回调。
- 设置／AI：settings kit与SettingsModal、CustomSelect、`VisPlaygroundSampleStage.tsx`、`services/aiText.ts`、Android AI模块／插件桥和测试；不改car.css、App或样式目录其他文件。
- 样式：visualizer各模式／背景及registry、tuning、types/store和原图片资产通路；避开预览、Subtitle、Shell／Renderer与Root背景快捷控制文件。
- 图库／缓存：Grid3DSlider／DesktopGrid3DSurface／GridView、具体AndroidCoverGrid、缓存hook与coverCache、测试；Root保留Grid3D外壳／平台入口。
- Root：App组装、CarNavigation、车机CSS、FloatingPlayerControls／动作、底部布局、首页汽水门槛、i18n、版本／依赖／文档、构建和发行。

## 实施任务

- [x] 返回逻辑先red→green，原生根返回移后台；App接命令／搜索及具体浮层逐层关闭。
- [x] 自动切歌不抢页回归；显式点歌保留正常播放入口行为。
- [x] 图库和封面缓存回归：旧内核持久命中、并发2、URL释放、只挂载可见卡片，平铺／列表／展开往返。
- [x] 播放页5秒空闲隐藏与触摸唤回，其他界面和弹窗不自动隐藏；主界面空间随导航显隐变化。
- [x] 控件实际浏览器几何、下拉虚拟行高、数值、预览尺寸修复；删除Android重复设置／顶部目录。
- [x] AI从表单加密保存到实际HTTP请求／响应解析测试，未知配置不可用，错误不假成功；Root恢复启动配置。
- [x] 全部官方样式／背景按需恢复，默认仍轻量；Root按原锁恢复6依赖，既有包不升级。
- [x] 汽水guest推荐／场景入口与纵向歌单可达，复用已接通Omni，保留账户个性化边界。
- [x] 播放控制集中、面板入口下移、字幕／背景快捷开关，时间线源码退役；面板／通知／返回和系统栏遮挡统一修正。
- [x] 类型、必要专项和完整回归；浏览器先批量看实际设置／图库／播放界面，再构建同签名car.10验证Native返回、恢复、切歌和双内核。
- [ ] 更新README／完整反馈对照、推送main、私有Release附件服务器SHA验证后发布；保留car.9作对照，不自动再删版本。

## 验证重点

根返回后PID／页面内标记不变；Back只退一层，设置下拉先关下拉再关设置。新歌自动到来不能抢走搜索／收藏／设置。隐藏时可唤回且不吞后续操作，拖动进度时不能隐藏。大量封面和长名称可滚动且不全部初始化。旧WebView预览非零高，开关旋钮／数值／选项完整位于触控外框。真实AI的端点／模型／密钥状态与请求一致，错误不退化成假模型成功。

不在模拟器／大构建并行时跑完整Node回归；不改超时或跳过保留功能失败；所有实车／真实账号与GPU条件按实际记录。
