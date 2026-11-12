# car.29：样式区域滚动阻断

用户反馈显示与主题中，从“当前样式”区域拖动无法继续向下滚动设置，只能从区域外滚动。

根因是`PictureChecks`无条件使用`overflow-y:auto`与`overscroll-behavior:contain`：设置中的随机候选区没有maxHeight，完整展开后没有内部可滚动空间，却仍切断了向外层的滚动链。真实浏览器滚轮回归在原实现中得到外层scrollTop=0，限高弹层对照可正常内部滚动。

最小修复按已有maxHeight区分：完整展开使用overflow-visible／overscroll-auto，手势交给设置页；限高弹层继续overflow-y-auto／overscroll-contain。不增加配置、触摸事件拦截或逐帧状态，也不改变随机候选、点击、键盘或播放逻辑。

验证：

- 两个真实浏览器输入用例由一红一绿变为全绿：展开区滚轮与CDP触摸上划可移动外层；上划不误勾选，单击仍能切换；限高区内部滚动且到边界不穿透。
- 相关随机选择／设置单测11项通过，完整TypeScript检查通过。
- 新探针只使用合成选项，不启动账号、音乐网络或真实歌词渲染；不是实车／旧安卓内核验收。本轮不重试已记录不可用的模拟器。

版本`0.7.23-car.29`／versionCode29，[私有Release](https://github.com/weisun23/folia-car/releases/tag/v0.7.23-car.29)提供同签名覆盖包。car.28的QQ内容与car.27既有验证边界保持，未改SDK或删除旧版本。

工件核对：源码`b5d8cfe11b42901672a07999ef2a3c65fdd8854b`，APK21,405,672字节，SHA256 `0b06d1a0c96293e5d630d5ac91368ae3d3e194990440f41a3ceddbaa6e56cbf0`。网页／原生构建通过；包名、版本、内嵌源码身份、开发探针排除及原测试签名均已核验。
