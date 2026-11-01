# car.13 手机封面流量、返回列表与息屏恢复

用户设备为小米14，系统版本／WebView版本尚未取得。反馈：同位置反复拖动也耗流量，停止拖动则流量停止；不播放，息屏数分钟后解锁整个应用连导航都白，触摸后恢复；系统返回从播放页到列表像重新加载。

## 已确认修复

**封面持久缓存失效。** OPFS按SHA256.bin保存图片，真实Chromium的getFile().type为application/octet-stream，读取器让它覆盖数据库中正确的image/png描述符，并当作坏缓存删掉。视口卡片卸载再挂载后就又下载相同URL。修复只在文件本身无有效image类型时，恢复已保存的图片描述符；无效／空缓存仍按原逻辑清理。

**播放返回卸载列表。** 系统返回调用应用历史，并没有location.reload；原策略进入player后350ms让Home返回null，释放资源／目录会话。Android现保留当前Home与集合子树，隐藏时不绘制、暂停墙运动与新封面队列，已有图片节点／blob地址保留。普通Web保持原卸载行为。保留的是当前列表视口和业务会话，不把整张歌单全量DOM常驻。

保留DOM还需避免透明挡点击：Home子层有内联visible／auto，仅隐藏祖先不够，已给暂停树后代强制visibility hidden和pointer-events none。新paused标记已加入PolaroidCard／MapCard自定义memo比较；稳定其他属性时隐藏卡也会更新暂停状态，未完成队列不再继续启动，前台播放器自己的封面仍可加载。

## 息屏白屏：处理与证据边界

整个应用包含导航都白，更符合原生绘制恢复问题，尚不能确定小米硬件／内核根因。框架原本已调用WebView.onResume与resumeTimers，没有重复调用它们。MainActivity新增：暂停后、Activity恢复且窗口有焦点／WebView附着时，仅一次postInvalidateOnAnimation。首次启动不补请求，重复焦点不重复请求。不重载、重建页面、清数据、伪造触摸、切软件渲染或自动播放。

依据[Android绘制说明](https://developer.android.com/topic/performance/views/hardware-accel-views)，invalidate用于请求更新显示列表；[Chromium文档](https://chromium.googlesource.com/chromium/src/+/HEAD/android_webview/docs/software_draw_deprecated.md)明确不建议WebView软件绘制。[相似上游报告](https://github.com/react-native-webview/react-native-webview/issues/3427)描述真实设备白屏后触摸恢复，但不能当作本项目已复现小米问题的证据。

实际API34／WebView113／360×800隔离AVD：car.12暂停息屏252秒，原问题未复现；候选car.13同样暂停息屏249秒，解锁后1秒和5秒截图在任何CDP重连前拍摄，没有应用内容触摸，均显示正常内容／导航；窗口内marker、同一墙节点及位置保留，playing仍false，原生恢复重绘日志增量1。该恢复证据源码fc9fe4e7，最终包只追加隐藏输入与memo边界，其原生恢复代码相同。

**不能据此宣称小米14白屏已经确认修复。** 当前是针对静止页面原生恢复的一次补偿，需要小米14按“暂停→息屏数分钟→解锁不触摸”回归。如果内核GPU上下文本身故障或厂商未触发暂停生命周期，单次View失效请求未必足够。

## 验证

- 真实浏览器受控HTTP设Cache-Control:no-store排除HTTP缓存：同一键修复前8次读取下载8次，修复后1次。实际hook四卡共两URL，卸载重挂8轮、隐藏返回、整页刷新，OPFS／无OPFS两种存储均每URL只下载1次，图片解码成功、每调用方URL独占。
- 最终APK直接调用实际打包的缓存入口8次，取图fetch仅1次、返回8个独占object URL，均恢复为image/png；物理.bin仍为application/octet-stream、68字节。该Native专项用本地受控Blob来源，真实HTTP次数由上一项覆盖，不能混称Native公网流量测量。
- 真实App浏览器先确认原节点在350ms后断开，再验证保留同一列表／有图封面节点、src、transform、scrollTop、目录key／筛选，返回不新增首页资源请求。后代隐藏、原坐标不命中透明首页也先红后绿。fixture从Web加载后切Android展示边界，因此其中点赞计数刷新有原生runtime不可用警告，不当作真实平台联网验收。
- 最终APK实际可信点击进入player，再按系统返回：目录墙和歌曲集合节点／位置保留，隐藏时visibility hidden、pointer-events none，旧树不挡点击。原生QA片段没有内嵌封面，图片节点／src保留的完整断言在有图浏览器夹具覆盖，Native另做实际缓存Blob验证。
- 初次Native准备时模拟器的本地曲库夹具为空，脚本准备失败不计通过；未改产品清库逻辑，使用系统目录授权重新导入隔离AVD中3段既有WAV。随后car.12→car.13覆盖安装前后local_music与分配均保持3，最终包再安装仍保持3。没有触及用户手机或真实账号。
- 本轮按风险跑专项：6文件31项、6文件38项、最终memo等3文件16项通过（有交集，不能相加）；浏览器返回／两墙冻结3项通过，最终隐藏命中专项另复验通过。真实卡片memo红测覆盖普通／fullBleed两种，旧比较器隐藏后队列3→5，修复后停止多余启动且loaded img/src保留。
- 类型检查、网页／APK构建、38项原生测试通过；lint为0错误／24警告。没有把car.12的全量数量冒称本轮重跑；本轮没有重复无关全量。

手工缓存回归：`test/manual/androidCoverCacheCheck.mjs`；返回回归：`test/ui/androidPlayerKeepsLibrary.spec.ts`；冻结定位：`test/component/androidWallResume.spec.ts`。原始JSON、截图和阶段失败记录保留在忽略目录`release/qa/car13/`。已停止项目模拟器并恢复窗口／字号。

## 交付

最终应用源码`2d86e7ae2a60157e22f77d72f85e74794bdbfca5`，包名io.github.weisun23.foliacar；Folia-Car-0.7.23-car.13-debug.apk，21,773,629字节，versionCode13，minSdk24／targetSdk36。SHA256：`bf1ac2a12fa50e845d1a35d8626adfec7998a2c39c02d9e909fa8d360a6edec7`。v2签名已验，证书SHA256仍为`c43707afef73a728587ae48aed05a1ace79ee20c0e4493e4d316527aca921aac`，可覆盖旧测试包。已发布私有[car.13测试包](https://github.com/weisun23/folia-car/releases/tag/v0.7.23-car.13)，Release ID 430620670；草稿阶段与发布后均核对两附件大小／服务器SHA256，标签指向上述源码，非草稿、prerelease，仓库仍私有。

| 附件 | 字节 | GitHub SHA256 |
| --- | ---: | --- |
| Folia-Car-0.7.23-car.13-debug.apk | 21,773,629 | bf1ac2a12fa50e845d1a35d8626adfec7998a2c39c02d9e909fa8d360a6edec7 |
| Folia-Car-0.7.23-car.13-debug.apk.sha256 | 101 | ecf0bf004a316a82814f94f18b026bd50197d65435f12b9cf80969ad674716f4 |

main与README已推送；小米14白屏仍明确待真机回归，不因发布而改成已修复结论。本轮保留car.12及既有对照包。
