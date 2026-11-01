# car.13 重复封面流量、播放返回与暂停唤醒排查计划

> 用户实测小米14：不播放，息屏数分钟后整个应用白屏（含导航），触摸才恢复；同位置反复拖动耗流量；系统返回列表像重加载。仅main，保留既有修改及@note，零新增依赖。

**目标：** 修复已复现的缓存失效和返回卸载；对白屏沿原生恢复绘制方向补可验证的单次恢复，明确小米真机仍待回归，不以重载/伪造手势隐藏问题。
**结构：** 复用binaryAssetStore的既有MIME描述符；Android保留当前Home会话而暂停可见绘制与新封面排队；框架本已恢复WebView/计时器，只在暂停后重新获得窗口焦点请求一次原生绘制，不改播放/页面/硬件加速模式。

## 已确认与边界

- 真实浏览器OPFS .bin文件getFile().type为application/octet-stream，覆盖正确image/png描述符，读取时被误删；同一固定键8次读取真实HTTP下载8次，最小MIME修复后1次。
- currentView=player后350ms卸载Home子树并释放资源／目录；系统返回本身没有location.reload。浏览器可测原map断开→修复后同map/img/位置/筛选保留。
- 白屏包含导航，更符合整个WebView恢复绘制问题；目前Chromium冻结／恢复专项不能复现，小米硬件根因尚不能声称确认。保留该限制。
- Android官方绘制说明要求invalidate更新display-list；Chromium WebView文档反对切软件渲染。采用恢复焦点时的一次postInvalidateOnAnimation作为针对性补偿，不是已证明修复所有小米白屏。

## 实施与验证

- [x] 封面：binaryAssetStore.ts和真实存储/HTTP计数回归；OPFS与IndexedDB，重挂8轮／刷新只首次下载；损坏缓存仍清理。
- [x] 返回：App及buildHomeSurfacePresentation仅Android保留当前Home；隐藏时不绘制。测试实际系统返回入口、同节点/图片地址/位置/目录会话，请求不新增。
- [x] 隐藏队列：复用isInteractive/isActive传给既有缓存hook的独立暂停标记；不清已加载图片，不影响播放器前台队列。不新增store或新渲染框架。
- [x] 原生恢复：MainActivity仅暂停后、恢复且有焦点/附着时补一次绘制；不重复WebView.onResume/resumeTimers，不reload/清缓存/伪造触摸/切软件层。
- [x] 类型、缓存／网格／导航专项回归与匹配风险的真实HTTP／原生构建／测试／lint，不重复无关全量。
- [x] 实包Android暂停→息屏3分钟→唤醒无触摸，确认画面、同一WebView标记、位置、仍暂停；结合受控HTTP确认重复访问不重新下载。
- [x] 更新README／验证记录，发布同签名car.13及SHA256到私有Release；保留car.12，核对服务端附件。

## 依据

- https://developer.android.com/topic/performance/views/hardware-accel-views
- https://chromium.googlesource.com/chromium/src/+/HEAD/android_webview/docs/software_draw_deprecated.md
- https://github.com/react-native-webview/react-native-webview/issues/3427 （相似症状的上游报告，不能当本项目或小米14已复现证据）

阶段证据与设备边界见 [car.13记录](../../car/car13-phone-regression-2026-11-01.md)，小米白屏未复现，不把模拟器正常恢复视作原机修复证明。

已完成代码、匹配风险的验证及私有发行附件校验；硬件原问题未复现的边界保留，须由用户小米14安装后回归。
