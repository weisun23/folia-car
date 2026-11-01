# car.12 设置页面与默认四向封面墙实施计划

> 执行采用独占文件的并行任务及先红后绿验证；用户已确认本设计并要求直接实施。使用main，不创建分支或工作目录。

**目标：** Android设置成为内容区完整页面；恢复四向铺开的官方封面墙作为默认，支持本机持久选择纵向轻量网格。
**结构：** 复用现有SettingsModal内容／状态／返回入口，不新建Activity或WebView。进入设置隐藏首页并暂停其可见渲染与封面排队，音频／队列／数据状态继续；返回保留浏览位置。复用官方网格suite的四向目录与歌曲网格及已有可见区裁剪、缓存，不重新实现第二套封面墙。
**技术：** 现有React、Zustand、Framer Motion、Capacitor、Media3，零新增依赖。
**设计依据：** 用户上一轮已认可设置完整页、双浏览方式方案，本轮确认四向墙默认且默认方式可选。

## 约束

- 一项本机UI偏好：useHomeLayoutSettingsStore.androidLibraryView，值wall／grid，默认wall，键android_library_view；它是设备浏览界面选择，不同步强制覆盖其他设备，不是新的视觉调参。
- 普通Web／Electron的行为保持原样；仅Android启用本轮页面和浏览方式。
- 窗口尺寸决定手机／平板布局；48px主要触控、旧WebView74兼容、系统边距、保留全部@note。
- 首页歌单／目录与歌曲集合采用同一偏好；仍可使用原列表与展开操作；恢复四向触摸拖动，不能只恢复横向轮播。
- 仅渲染可见封面与必要缓冲，沿用本地封面缓存／并发控制；不可把全部歌单封面一次加载。
- 保留原生播放、切歌、歌词时钟与已有返回层级，不清空用户曲库或账号。

## 任务1：设置完整页面

文件：SettingsModal.tsx、App.tsx、components/app/presentation/buildHomeSurfacePresentation.ts、android/car.css及对应测试。
- [x] 写失败测试：Android设置无居中遮罩、占满导航以外内容区；主页不可见且不继续封面／动画；关闭恢复原层级。
- [x] 最小实现：复用已有页面和状态，首页保留业务／会话但可见渲染暂停，主视觉延续car.11卸载逻辑。
- [x] 类型／专项验证；旧核、手机／横竖屏实包确认，音频继续与返回保持。

## 任务2：恢复四向封面墙

文件：library/suites/grid/home/DesktopGrid3DSurface.tsx、directory/GridMap.tsx、collection/GridView.tsx及现有封面卡／测试。
- [x] 复现Android始终纵向路径，补四向拖动／有限挂载／返回测试。
- [x] 根据androidLibraryView选择官方四向路径或现有AndroidCoverGrid；首页与集合一致，触摸无hover依赖。
- [x] 保留本地缓存及可见区加载，旧核降级语法，不新增连续React高频状态。

## 任务3：默认偏好与交付（Root）

文件：useHomeLayoutSettingsStore.ts、HomePage.tsx、本轮i18n文案、版本／README／验证记录及必要脚本。
- [x] 先测未保存默认wall、非法值回退、grid／wall保存与重载、实际设置控件切换。
- [x] 增加现有设置组中的默认浏览方式选择，修改立即生效；普通Web保持原显示。
- [x] 集成专项、类型、网页／APK构建、原生测试／lint；一次批量实包检查与必要缺陷确认，避免无界重测。
- [x] 检查真实四方向拖动、纵向模式与重启记忆、完整设置页面、返回原位置、音频进度、缓存与有界封面节点。
- [x] 独立检查当前范围，更新README、发布同签名car.12 APK／SHA256到私有Release，核对服务器附件并推送main。

## 重点边界

空歌单／少量与大量项目、切换布局时当前焦点、短窗与旋转、设置二级预览／弹层返回、旧核WebGL不可用都必须保持可用。真实账号、实车手势与性能仍按设备验收，不用模拟器冒充。

执行证据与阶段限制见 [car.12记录](../../car/car12-settings-wall-2026-11-01.md)。最终发行附件和标签已按实测记录核对，全部实施与交付步骤完成；实车／真实账号边界继续明确保留。
