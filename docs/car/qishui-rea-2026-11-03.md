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

上述11月3日静态结果尚未给出可移植到车机的签名实现，也不能证明服务端接受Folia或普通VIP整曲可播。11月6日的普通客户端扫码原型已通过二次验证、会话交换和账号核验，但取流仍未通过；后续记录见[协议核验记录](qishui-source-search-2026-11-02.md)。

## 2026-11-06：REA定点分析越过整包内存限制

本轮仅静态分析同一份官方21.4.0 APK，原文件SHA256与前述记录一致。没有运行目标APK或原生库、读取用户账号、重新扫码、修改正式客户端或发布新包。

### 工具与证据范围

- 复用已安装REA 6.4.0公开CLI入口、JDK21和已校验的JADX MCP 0.7.1。只设置当前任务子进程环境，单worker、2048MiB堆，不修改Codex/MCP注册或全局Java配置。
- 从原APK复制classes6/8/13/21的**原始DEX字节**及原始manifest，制作单DEX分析载体。原成员到载体成员的映射、大小、SHA256及载体SHA256保存在`release/qa/qishui-rea-2026-11-06/slice-provenance.json`；四份载体最终哈希复核通过。
- 载体不是官方安装包，不可用于安装/发布。它缺少其他DEX与资源，跨切片引用不完整；REA证据主体的摘要属于载体，不能冒充完整APK分析。
- 得到18份REA类/方法证据。`MSManagerInitTask.e`未恢复方法体，不能按成功请求标记为已反编译。`k3.a`虽然返回Java声明文本，但它是native声明，并没有恢复其原生算法。

### 已经确认的关系

| 问题 | 结果与证据 |
| --- | --- |
| 官方App是否实际初始化这套SDK | `com.luna.biz.main.init.MetaSecSdkInitTask.c`构造MSConfig并调用MSManagerUtils.init；`k`注册冷启动、设备/安装ID、账号、模式、可播状态、Activity等报告插件。REA证据`ev_1bbe4268fb8fa15ede6ea3bfab6086169e44b1fc4f489ca1ecf406d5908747e2`、`ev_e1605e64a9f93af9ad18a6a417e7dc721d2e6f3ed8cf20eb4b18827715f3c44e`。 |
| 初始化怎样进入原生层 | `MSManagerUtils.init`委托`ms.bd.c.i3.c`；后者要求Context和配置，加载`metasec_ml`，把配置转为native值并经`k3.a`执行初始化。REA证据`ev_1eb7fd84ba71acc76a0b7d41ca74564d1273dabb13aa909d1dcd9cfbba12abc6`、`ev_bf5c60cd6fb13d471081d4f396c7bcba19997315895996281a2c8471db6a005a`。 |
| JNI声明是否存在 | `ms.bd.c.k3.a(int,int,long,String,Object)`是static native入口；Java文本只是声明，不含机器码实现。REA证据`ev_9ca9f718e7c5c47983da6ac938ca7ff56d58567ea895ed495891b67889113f53`。 |
| 可疑签名/特征接口怎样调用原生层 | `MSManager.getFeatureHash`委托`ms.bd.c.f3.getFeatureHash`；后者把字符串、字节数组及原生实例句柄传入`k3.a`，将返回字符串对组成Map。仅证明接口调用链，尚未证明音乐取流调用它。REA证据`ev_68a32dc4d2d5ef285a8b2f507912a36e9b2ec7ef39d127fdb4fba0eee9bd7fff`、`ev_8becd9b91731a896f6d27f7a4116309fc5ee4272c9da4ecec02642185dc82a38`。 |
| 配置包含哪些状态 | `u2`字段包含App/SDK ID、许可证字符串、Device/Install/Session ID、渠道、采集模式及回调等。只记录字段名，不记录实际许可证或签名密钥。字段存在不证明许可证与包名/证书的具体校验规则。REA证据`ev_759d1238ab372e0369d7afebba43aac34d7417c9f387bbad5b0a9eac7704114b`。 |

### 普通工具的辅助观察（不冒充REA证据）

- Android SDK `dexdump`逐DEX流式定位目标引用；完整反汇编不保存，只保留指定SDK调用/接口路径的匹配项。App启动与账号/设备更新代码确有设置设备、安装及会话ID的调用。此类静态引用不能证明运行顺序、实际参数值或反射调用。
- `getFeatureHash`同名命中中还存在广告用`PglMSManager`，已与本次MetaSec链分开；不能把广告SDK的调用当作音乐取流。
- 静态字面搜索未建立`/luna/media-player`到上述候选方法的完整路径；路径可能动态构造、编码或来自其他层，不能据此说接口不存在。
- 用隔离目录中的固定pyelftools 0.32与Capstone 5.0.6辅助检查ARM64库，未修改全局Python或项目依赖。`libmetasec_ml.so`成员SHA256为`c6831ab265a0cb76dacfa3b7041e9ea0f706490106a74e12f39058671cc14fe3`，依赖Android的log/dl/android/m/c库；动态符号表只公开`JNI_OnLoad`，没有直接的Java_*导出。
- JNI_OnLoad声明所在的820字节范围出现计算后的间接跳转和无法解码的字；符号的节索引与地址区间还有不一致。保留原始异常，不把线性解码当实际执行路径，不据此断言解包或恢复JNI注册表。尚未映射`k3.a`对应的原生函数。

### 结论与剩余缺口

本轮已经从“只看到库文件”推进到官方App初始化、配置、Java包装和JNI声明的静态证据，但没有完成取流签名的算法或可移植性验证。当前REA的Windows Ghidra配置未就绪，且已声明的Windows配置不支持该ARM64 ELF；未绕过工具准入，也没有安装WSL或修改系统权限。

下一阶段的必要证据是：确认真实音乐取流使用哪条签名路径、解析或观察JNI注册映射、在合适的隔离Android环境核验SDK初始化依赖，最后以有效账号验证服务端是否签发整曲。上述任一项尚未完成，都不能宣称已实现普通VIP整曲或可独立发布的单APK方案。

## 截图中的多尺寸卡片墙

截图最符合官方Bravais集合墙：100首以上使用001起的三位编号；Lattice也复用相同墙面模板，但初始序号通常两位。官方基线的`components/wall/blockTemplates.ts`采用12×8块、每块12张卡、四套模板及镜像选择，形成稳定的多尺寸矩形拼贴，不是每次拖动随机改尺寸。

car.7提交`0832788f0b029bb645158e7466becccd48f070e7`确实删除Bravais、Lattice及共享墙面引擎。当前四向墙与纵向网格均属于grid suite，改变拍立得外观或卡片比例不能恢复该拼贴布局。恢复建议是作为可选界面、默认仍保留轻量；完整官方布局或减少动效的多尺寸外观范围已向用户询问，当前尚未选定，car.17不宣称已恢复。
