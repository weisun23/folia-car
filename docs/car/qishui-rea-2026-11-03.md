# 汽水官方讨论与 REA 静态分析记录

## 官方讨论指向的实际方案

[issue372](https://github.com/chthollyphile/folia-major/issues/372) 有两条明确路径：PC版调用官方客户端的原生签名组件，并处理加密音频；车机协议通过用户主动抖音扫码授权，只播放返回的未加密地址，后者已通过PR760成为Folia内置适配。[issue854](https://github.com/chthollyphile/folia-major/issues/854#issuecomment-6383024866) 中维护者说明当前不提供解密，提到社区桥接模组但未具体测试；[issue916](https://github.com/chthollyphile/folia-major/issues/916#issuecomment-6460400950) 同样解释这项设计边界，关闭讨论不等于手机版VIP整曲已修复。

[folia-soda-music](https://github.com/syh0119/folia-soda-music) 模组要求本机安装并登录汽水PC客户端，从该客户端自动探测登录态和原生组件，再经本地Subsonic服务接入Folia。它不是独立Android扫码方案，本次只核对公开代码与说明，没有运行读取其他App凭据的程序，也没有恢复模组系统。

## 实际分析目标与工具

从[官方公开下载页](https://www.qishui.com/download)的静态资源取得发布短链接GMg3，再跟随到官方安装包CDN。APK为`com.luna.music` 21.4.0／100214030，129521087字节，SHA256 `f6a76adfb96af8f031be0d3b899f487f10599f9afcf8a73acf4f5580cffd7785`。只下载并静态读取，未安装或执行官方App，未读取用户设备、账号或其他App私有目录；APK签名归属没有作独立验证。

REA 6.4.0的归档检查成功，报告6255个节点、6392个成员出现项、21个DEX；因完整响应超出MCP传输预算，导出保留证据到本机任务临时目录，不把该响应错误当分析未执行。归档中可确认ARM64的`libmetasec_ml.so`（4501136字节）与`libsscronet.so`（6156984字节），但仅凭文件名不能认定取流签名具体位于某个函数。

原MCP缺少JADX引擎配置。已复用本机REA CLI，下载固定正式发布的jadx-headless-mcp0.7.1 JAR（42619858字节，SHA256 `6e5eacf500b64292bfb73c49797c1958f6ee44646e43e868039ae7feb573ff75`），配已有JDK21，仅用任务子进程环境，不修改Codex/MCP注册、全局PATH或代理配置。

## 观察、失败与边界

- REA包检查：2GiB堆不足，4GiB单worker成功，报告minSDK21／targetSDK30、91139类、6391资源。该数字是提供方报告值，不推断设备兼容性或运行能力。
- 聚焦`com.bytedance.mobsec.metasec`搜索：原始分页91139行、91066个唯一类名，触发REA数量／重复校验，结果必须标为partial，未删掉校验以制造通过。保留分页中出现MS、MSB、MSC、MSConfig、MSManager、MSManagerUtils及SwitchManager候选。
- 精确MS成员检查：4GiB仍在load_apk阶段内存不足，已停止，不继续扩大资源。没有获得REA方法体或成员声明，不能说已还原算法。
- 普通Android SDK辅助：仅从原APK抽取含精确声明的DEX，使用现有dexdump的声明输出交叉确认，不反汇编、不保存其他类或静态字段值。MS定义在classes21.dex（9696740字节，SHA256 `812a0e7c3eb785b22103c2f35740b22b9f4443e66cdcfbfa5bc428178c7aa925`），自身只声明构造函数，继承`ms.bd.c.q2`。q2定义在classes13.dex（10544980字节，SHA256 `a896d899881bb53453482efd009da0d9cfcd2a09c676348ae9e243338cfc7f81`），自身的构造与三个方法均无NATIVE标志，继续继承k3；未继续追查下一层。辅助结果与REA成功证据分开，不把Java包装层的声明当成已定位原生签名边界。

REA能够辅助缩小鉴权、网络和签名调用链的排查范围，但本轮静态结果尚未给出可移植到车机的签名实现，也不能证明服务端接受Folia或普通VIP整曲可播。未提取签名密钥、未复制闭源原生组件进APK、未执行破解或会员解锁。独立的普通客户端扫码原型仍停在确认后会话交换被拒绝，见[协议核验记录](qishui-source-search-2026-11-02.md)。

## 截图中的多尺寸卡片墙

截图最符合官方Bravais集合墙：100首以上使用001起的三位编号；Lattice也复用相同墙面模板，但初始序号通常两位。官方基线的`components/wall/blockTemplates.ts`采用12×8块、每块12张卡、四套模板及镜像选择，形成稳定的多尺寸矩形拼贴，不是每次拖动随机改尺寸。

car.7提交`0832788f0b029bb645158e7466becccd48f070e7`确实删除Bravais、Lattice及共享墙面引擎。当前四向墙与纵向网格均属于grid suite，改变拍立得外观或卡片比例不能恢复该拼贴布局。恢复建议是作为可选界面、默认仍保留轻量；完整官方布局或减少动效的多尺寸外观范围已向用户询问，当前尚未选定，car.17不宣称已恢复。
