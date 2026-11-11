# 汽水官方讨论与 REA 静态分析记录

## 当前进度：2026-11-11按用户要求暂停

用户明确“先记录进度，暂时不搞了”，本轮研究已停止。用户确认汽水账号已绑定手机号，可接受后续在手机内输入短信验证码登录；手机号和验证码不进入聊天。该选择仅记录为下次方向，本轮没有实现或调用短信发码，也没有启动新的真实授权。

- **已通过**：API36／ARM64上原生MetaSec装载、初始化、管理实例、六个非空安全头生成；匿名签名媒体请求返回一条媒体记录，模型强烈指向约60秒试听；参考文件缓存复用及小更新包、设备绑定加密导入和一次性消费保护。
- **当前阻断**：v7新PC/Web会话在电脑账号资料核验成功，但导入手机后的/luna/me返回1000006、无profile，因此未继续查歌曲。v8真机六安全头请求原生出码接口仍返回4044，无二维码、挑战或原生账号token；与电脑无六头探测一致。未确认两个错误码的完整官方语义，不能归因于会员状态。
- **账号条件已更正**：用户主要通过官方App看广告免费听，会员状态未独立核验。此前按“已确认普通VIP”的推论已撤回；广告完成权益、登录后的资源范围和整曲实播均未验收，不构造或伪造相关权益字段。
- **新发现**：当前官网公开入口已发布21.6.0／100216030，130437097字节，APK SHA256 `09da4d38716e8d0fb2b5cbaa8d6454a88f9b657f6a7a38facd283bacb204ae22`，已在电脑下载、验证APK签名并确认与旧参考包同一发布证书，未安装或执行。MetaSec ARM64库与21.4.0逐字节相同，SHA256仍为`c6831ab265a0cb76dacfa3b7041e9ea0f706490106a74e12f39058671cc14fe3`；新版账号SDK及协议差异尚未完整比对。服务端匿名控制提示升级应用／联系客服，不能仅凭提示断定实际版本过旧。
- **下次继续点**：先核对21.6.0的账号SDK初始化及公共参数／设备配置，明确当前仅显式初始化安全SDK、未显式完成账号SDK初始化的缺口；再核对官方手机号验证码登录及安全验证流程，确认不会误建其他账号、不会把Cookie伪装成X-Tt-Token。流程核对通过后，才请用户在手机中主动输入已绑定手机号并点击发送验证码。不要重复已通过的v1–v6测试，不重放已消费／过期登录文件。
- **已停止的运行状态**：本机4397、4399均无监听，未发现仍运行的本轮扫码、下载或REA子进程；SDK初始化静态子任务已中断。`account-init-contract-v8`仅有部分方法／声明证据，最小初始化合同仍未完成。手机测试包需由用户点击“退出并停止测试进程”；保留数据便于后续继续。

最后用户实测包为v8原生入口检查包，33183字节，SHA256 `464128bc4dcf58bfeb97e84503fefaeca8c57d418d33fd8f4ca8551895be3ee0`。本轮没有修改或发布正式车机版。现有研究工件保存在`release/qa/`与本机工具临时目录，未将官方APK／库／配置或账号凭据提交到仓库。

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

## 2026-11-06续：独立Ghidra、请求桥接与离线装载实验

本轮沿用上述官方APK和原生库，不修改car.25。以下Ghidra与Android SDK结果属于独立工具证据，不能冒充REA运行结果。完整本机报告保存在忽略目录`release/qa/qishui-ghidra-2026-11-06/`，不提交官方APK、原生库或完整反编译产物。

### ARM64原生静态分析

- 独立安装官方Ghidra 12.2和Temurin JDK 25.0.5+8，只设置任务进程环境，不改变系统Java或REA准入。下载包SHA256分别为`2c2cd776db3c1f6a097ba418922378ac3649cadd5e844a6f5f088ae628a7be67`、`636bdc13dc649ddc7d5921c5c7d23cca6e44fd19d662b45cc9c02135a6c96c42`。
- 全库自动分析遇到混淆后没有及时收束，已停止，不记作成功。后续用`-noanalysis`限定函数窗口；基线项目为`QishuiTargetedBase`，后续处理为只读，不修改原始库。
- 入口和邻接函数均与原文件字节核对。对JNI入口六处间接跳转添加人工控制流提示，只影响分析数据库；伪代码仍被不透明条件和BRK截断，`decompileCompleted`不代表已恢复完整语义。报告：`targeted-base.json`、`flow-overrides.json`。
- 静态指令在原始VA `0x29770c`附近呈现JNI RegisterNatives的调用形状：函数表偏移`0x6b8`、一个方法记录、函数指针候选`0x297890`。邻接代码也出现与FindClass/GetSuperclass槽位一致的访问。证据：`jni-slot-29770c-local.json`、`registration-candidates.json`。尚未确认运行时对象类型、注册类名、方法名和描述符，不能将候选函数直接认定为`k3.a`，也没有恢复签名算法。

### Java请求链的新证据

| 观察 | 证据与限制 |
| --- | --- |
| `h5.a(long)`注册全局安全因子回调；`g5.onCallToAddSecurityFactor`进入`k3.a` | REA `ev_6377f2306b9276405f8cc530ff6c7e2aba56ff5f28d6b48aaac900211a0b9540`、`ev_25c7957bb07b97f79277ad8a0b7243e0e9e01d289cccaaa1b33881b1f118211a`。后者存在控制流恢复异常，不照抄为可执行代码。 |
| OkHttp安全拦截器将安全因子Map追加为请求头 | REA `ev_7b4c204c3971114b46afb6a40e064a6057ab8cf329443268d2e4d86ce49d6ade`。这是带条件的全局网络桥，尚未证明媒体客户端实际安装此拦截器。 |
| 官方21.4.0另有`POST /luna/media_v2`，`MediaRepo.Y`调用它 | REA `ev_e6535ed95d49a89734bef6f302e4644db8f8e97cb49caf73638c5b9253f30652`、`ev_fdca8e621e136b10f33d1478e8efb4fd0b0788baf3201862d2effc03743ba436`。返回模型含播放信息访问器，未发出该接口请求。 |
| 媒体客户端由`RetrofitManager.create(MediaApi.class)`构建，发现`SsRetrofitClient`构造候选 | REA `ev_3550d59afe058d9bc7212c2d0f43b70bc62a790e37460e094130dcd548d57a7c`、`ev_6db4ae0438e669518e94cfa3c06b473353870655d978626846c1d7459b13b19d`。字段装配与底层transport仍不完整，不能仅凭类名确定OkHttp/Cronet路径。 |
| 播放信息模型有URL、时长和过期时间的声明 | REA `ev_aacb935cf76b7bf69a5b05e5ae54a510c8181def8b4a18787a119968a499ae79`。字段/访问器存在不代表已得到音频或整曲权限。 |

请求模型字段的静态核对保存在`java-network/media-request-shape.json`。其中最小字段骨架不是已经验证合法的请求；类型编码、附加参数及服务端接受条件仍未知。此前对`/luna/media-player`的失败不能覆盖所有新接口，发现新接口也不能直接推翻此前实测失败。

### 独立离线装载包

本机实验包：`release/qa/qishui-sdk-load-probe/Qishui-SDK-Offline-Probe.apk`，包名`io.github.weisun23.qishuiprobe`，约123.5MiB；源码、构建脚本和结果在同目录。它嵌入已校验的官方参考APK，所以明显大于正式Folia包，仅作本机实验，不上传Release。

- 最低API26、目标API28，独立包名，未声明任何权限，不替换Folia；Android SDK检查确认无INTERNET权限。普通debug签名和ZIP对齐校验通过。
- 必须手动开始。先核对ARM64及原始工件SHA256，再用隔离ClassLoader装载官方类与库，只调用`i3.b(Context,String)`及`MSManagerUtils.versionInfo()`；不传许可证、不做业务配置、不登录、不调用签名或取流。
- REA已核对这两个入口：`ev_45f5adf805795a9cecf12f38cbeabd95a3bce9a7236494721f017ff722b7862f`、`ev_a55de9bbd49bb4cb7d44fe028512610c18431cf341971763f29fced8b33e73e0`。加载器还经过App包装层`LaunchOptUtil`与`LunaLibrarian`，并有失败后从APK提取库的回退路径（`ev_354a0ae67d2d3655600d2909623b2a1f96fddde5a0f83c7be58d3fdf4add714a`、`ev_d78bcb7a161cdab01a898c8bf4bb1cdc0c0bd1fdf94c73f4c2a6f9b3ca5ff5ad`）。装载失败必须区分包装环境与SDK要求，不能直接推断协议不可行。
- 每阶段先写本包私有目录中的安全摘要，异常只保留类型；重开可显示最后结果。原生崩溃不能被Java捕获。未声明联网权限也不代表不透明SDK完全不读取设备信息。
- 实际API34模拟器报告`x86_64`、native bridge为`0`，官方APK只有ARM64库。安装和启动成功；点击后返回`unsupported-abi`，参考APK/原生库未解包、SDK未执行，重复开始被禁用。退出重开后的结果保留检查见`emulator-report.json`。这些检查不等于ARM64装载成功。

### 用户回传ARM64真机结果

用户随后回传测试包JSON：API36、`arm64-v8a`，`phase=completed`，`referenceHashesVerified=true`、`nativeBridgeLoaded=true`、`versionCallCompleted=true`，版本返回字符串长度60，总耗时1502ms。`sdkConfigured`、`accountAccessed`、`signedRequest`、`internetPermission`均为false。完整脱敏结果保存在`release/qa/qishui-sdk-load-probe/arm64-user-report.json`；这是用户回传的运行证据，不是本机ADB采集，JSON本身不含设备型号或安装包SHA256。

这份结果支持：在该设备和本实验包装方式下，SDK低层装载、Context绑定及经JNI的版本调用可以完成，未遇到阻断这些调用的App包装层依赖。它不证明完整SDK能够独立提供业务能力，也不能外推至所有Android版本或车机。

下一阶段转向业务初始化条件。已有`i3.c`静态证据显示：要求Context、配置及AppID或SDKID，将配置序列化后调用另一项native操作并检查布尔返回值；成功后还有回调与任务注册。版本调用没有经过这条业务初始化路径。因此需要分别核验配置与授权依赖、实际媒体请求及有效账号整曲响应；当前仍不能宣称普通VIP整曲可播、手机版接口已接入或可发布新版Folia。

随后精读`u2.toNativeValue()`确认：App/SDK标识、许可证字段、设备/安装/会话标识、渠道、客户端类型及附加信息被序列化后一起交给native层（REA `ev_e35f1c5602948b2178431b19254de18a7b5849aa599a728631676e9f67ea7663`）。这里只核对字段与序列化关系，没有读取实际许可证或账号值；字段被传递不证明每项都必填，也没有证明服务端接受这些配置。后续应以初始化返回及实际请求验证，不能用版本调用结果替代。

### 后续：初始化配置与第二版离线实验包

- REA确认`MSConfig.Builder`继承`s2`；其构造器拒绝空应用ID、ID为0或空许可证，`build0()`还要求已设置客户端类型。证据`ev_af43c31eb0bd6594734c526ce10124db1b2fd29fdcb83fd96fb05053cc75f414`、`ev_4a35e69d4ed70415086da89f7d21ea7b7905aef5a7172343c12ddab427662414`。这是Java输入校验，不证明某个非空值能通过原生或服务端许可验证。最初使用`$Builder`作JADX类名失败，按实际类清单改为`.Builder`后成功，失败结果保留。
- 官方Android应用ID经`AppMetaInitTask.Companion.b → BuildConfigInfo → AppUtil.init → getAppId`注入，值为8478。工具类静态默认值为空，不能据默认值构造配置。证据`ev_37f2fbbfb9e394d33248606f5b76b65834afc9270adc161307cfc30bc796c7d6`、`ev_af8620fa8ce36b22fc90dda95192b4bb9dbb19d9998bbd03d4b99393f1fc9b44`。此前手机HTTP原型沿用PC应用ID386088的问题和修正范围见[协议核验修正](qishui-source-search-2026-11-02.md#后续静态分析修正手机版探针沿用了pc应用id)。没有重新使用过期会话或发起歌曲请求。
- `MetaSecSdkInitTask.j`在需要隐私弹窗或基础模式时返回290，青少年模式返回280，普通分支返回99999（REA `ev_467544a7e8c075dc0fa4961a0c9b2d8fd49fdb03e6fae33fed88861f0b92ec3d`）。第二版固定选择290，仅复用SDK的最小初始化配置，不运行完整官方启动任务，不注入账号、设备ID、官方App的渠道和业务回调，不篡改包名、签名或系统身份。模式常量来自官方条件分支，不等于已验证native层的全部采集行为。
- 第二版开始在本机忽略目录复用参考包自身的应用ID及许可证参数，参数从绑定证据的代码中提取，不使用伪造值，不输出原值或提交到仓库。这项实验不代表第三方集成已获官方授权。独立包仍未声明INTERNET或其他权限，SDK直接联网受Android权限控制；不访问用户账号，不生成签名，不请求取流。
- `release/qa/qishui-sdk-init-probe/Qishui-SDK-Init-Probe-v2.apk`为同一实验包名、versionCode2，可覆盖v1；不替换Folia。SHA256 `51673e4fd044b8c342f0d5b107ee8b60dfeb67252b57347e3aeb397928dc8508`，129540584字节。构建、v2/v3签名、ZIP对齐、原始APK摘要及无声明权限检查通过。
- API34 x86模拟器实际安装、打开并点击：原始APK摘要通过，真实Java SDK配置构造返回`configBuilt=true`，随后以`unsupported-abi-for-native-init`停止，未提取ARM库、未初始化native、未签名或登录。开始按钮禁用与退出重开保留结果通过，报告`emulator-report.json`与APK摘要绑定。初次启动遇到模拟器System UI无响应弹窗，等待系统恢复后才完成上述操作，未把该系统弹窗当成SDK初始化失败。
- ARM64分支将依次检查装载、版本调用、`MSManagerUtils.init`布尔返回、`get(appId)`管理实例、初始化前后安全回调是否注册；只输出状态和异常类型／类方法名。当前尚未执行这版ARM64分支，不能将v1成功外推为v2初始化成功。即使v2返回成功，也仍缺实际签名和服务端整曲验证。

### 用户反馈传输过大后的v3小更新包

用户已回传v1 ARM64成功结果，因此该测试应用私有目录已保存完整参考APK及原生库。v3沿用同包名、同签名，将完整参考APK从更新包移出；覆盖安装后先检查本地文件存在及原始SHA256，再运行与v2相同的初始化检查。没有裁剪DEX或降低文件校验，手机参考文件占用不变；不能先卸载测试应用或清除其数据。首次安装／数据缺失时明确显示`reference-cache-missing`及完整版准备步骤。

本机交付`release/qa/qishui-sdk-init-probe/Qishui-SDK-Init-Probe-v3-small.apk`：16799字节，SHA256 `a4de3a350c09a678eeed3a550326719ea27013513e530a81cd26af8ee5ca6b57`。相比v2的129540584字节，传输体积减少约99.987%。签名、ZIP对齐、无权限和无嵌入参考APK检查通过。API34 x86模拟器覆盖安装成功，本地参考文件摘要保持一致；复用文件后真实SDK配置构造成功，再按架构停止。另通过临时移开并恢复本模拟器专用参考文件，验证缺失提示；恢复后摘要仍一致。证据为`build-report-v3-small.json`、`emulator-report-v3-small.json`。仍未验证ARM64初始化，不将小包检查外推成取流成功。

### 用户回传v2初始化成功与v4离线安全回调检查

用户回传的`probeVersion=2`结果显示API36／ARM64、`sdkConfigured=true`、`initReturnedBoolean=true`、`managerAvailable=true`，`securityCallbackBeforeInit=false`、`securityCallbackAfterInit=true`，总耗时176ms；无联网权限、未访问账号或签名。记录在`release/qa/qishui-sdk-init-probe/arm64-user-report-v2.json`。这是用户回传的v2运行证据，没有安装包SHA256，也不是v3小包覆盖安装实测。它支持独立包中基础模式初始化、管理实例及安全回调注册成功；不能直接推出安全头可生成或服务端允许播放。

下一版仅增加一次离线`NetworkParams.tryAddSecurityFactor`调用；该包装方法直接委托已注册回调（REA `ev_779668bbfe990e0fb4ab69674ba5085068f65e80941a757197623ea987baed9b`）。候选URL使用此前原型域名及已观察的`/luna/media_v2`路径，aid8478，合成媒体ID为0，按固定UTF-8正文计算MD5并传入headers map。未核验该域名是否是官方Android运行时选中域名，数据不是有效取流请求；仅用于观察回调返回，不创建HTTP客户端、使用账号或发送请求。

报告只保留返回Map及非空值数量、白名单中的安全头名称，不保留任意返回键或签名值。v4用`requestSent=false`区分未发送与`localSigningProbeCompleted`等本地调用结果；空返回也可能由模式、候选域名或缺少上下文引起，不作能力缺失结论。

交付`release/qa/qishui-sdk-init-probe/Qishui-SDK-Sign-Probe-v4-small.apk`，16799字节，SHA256 `bd7f8e01d129d7eea647560a1a93df7658489eea02f67c73e3eb24bae6be9742`，同包名、versionCode4，可直接覆盖v2，不必先装v3。编译、签名、ZIP对齐、包信息、无声明权限和无嵌入参考APK检查通过；尚未执行v4 ARM64签名回调，不用v3模拟器结果代替本轮原生验收。

### 用户回传v4离线安全头生成成功

用户随后回传v4结果：API36／ARM64，参考文件缓存复用及摘要校验成功，SDK初始化、管理实例与回调注册均成功；`localSigningProbeCompleted=true`、`securityFactorReturnedMap=true`，返回6个安全头且6个值均非空，白名单识别到`x-ladon`、`x-khronos`、`x-argus`、`x-gorgon`、`x-helios`、`x-medusa`，总耗时254ms。`internetPermission=false`、`requestSent=false`、`accountAccessed=false`、`requestContextComplete=false`。记录为`release/qa/qishui-sdk-init-probe/arm64-user-report-v4.json`；来源为用户回传，不含安装包摘要或签名值。

这份证据将进度推进到“独立ARM64应用内，真实SDK可对本地合成请求返回应用级安全头”，其中包括之前PC/Web原型未具备的Helios/Medusa。它不验证各值的密码学正确性、服务端接受、账号适用范围或完整歌曲权限，也没有恢复native算法。254ms是本轮整个离线检查耗时，不是网络延迟或纯签名耗时。后续应先补齐真实Android媒体接口域名、请求字段和设备／会话上下文，再做受控联网对照及有效账号整曲验证；当前正式car.25仍不切换来源。

### v5匿名联网对照准备与本机验证

本轮确认官方`GlobalConfigInitTask.c`将生产API默认域名传为`beta-luna.douyin.com`（REA `ev_9405d08068c5e99f98bae9ae3338a2747001f52548334d5396eafce52d02eecb`），`HostUtil.init`把第二个参数用于生产配置（`ev_015b229722cca4237335aec81daa421186e58eec4ee37819009862da46e437c7`），`LunaApiHostProvider.getHost`按环境取API域名并添加HTTPS前缀（`ev_8bceae532173448e12fcf343cbf20f7ba56f4092bb7a3deed66bfbdca3bc8649`、`ev_24a733f2a4695006bcdad3c6e7cc6abd79c4a7a5e31c20c2e51c6ba67d010b26`）。内部渠道还能覆盖域名，未观察用户官方App当前运行时配置；所以将该地址标为构建默认值，而非所有设备永远使用的域名。

请求模型补证：`NetMediaTypeAdapter.write`写出serverValue，TRACK对应`track`，不是猜测枚举名称或ordinal；实际播放会创建track_param，限免参数中两个support默认值来自运行设置，未读取或改动。首轮明确选择匿名候选`media[{id:公开样本,type:"track",track_param:{}}]`，不注入限免／会员字段。详细证据和限制见`java-network/request-probe-shape-v2.json`。响应模型statusCode的实际JSON键映射仍未闭合，诊断仅识别实际出现的根级数字`code/status_code/statusCode/error_code`，不声称它们都是该接口正式字段。

v5新增且仅新增INTERNET权限，先初始化真实SDK，再对同一曲目、URL、正文和基础请求头发送一次无原生安全头控制请求与一次实时签名请求。基础参数使用已确认的aid8478及21.4.0版本信息、手机实际Android版本；UA为探针自身标识，不注册设备、不导入会话、不伪造设备ID或会员状态，保留`requestContextComplete=false`。该路径使用标准HttpsURLConnection而非复刻完整官方传输栈，不能将失败唯一归因于签名。

目标固定为HTTPS默认域名及`/luna/media_v2`，不关闭TLS验证、不跟随重定向、不获取返回的音频URL。每次连接／读取超时为8／10秒，只读取最多256KiB及1字节截断探测位。两次是探针的显式请求数；增加联网权限后SDK初始化自身可能另外联网。原始响应、错误消息、许可证、Cookie、签名及播放地址均不写入报告，只有HTTP状态、读取字节数、数值码、结构标志和异常类型。

交付`release/qa/qishui-sdk-init-probe/Qishui-Network-Probe-v5-small.apk`，20895字节，SHA256 `165847a03b79f17d664ddae3e3d5034aaacaf626cbc97fa378e8cd027b447dcc`。编译、签名、ZIP对齐及唯一INTERNET权限检查通过；新增响应提取测试先因缺少实现失败，补实现后5项响应脱敏测试通过，另5项内存HTTPS测试覆盖错误流、重定向、大小上限、异常脱敏和目标域名限制。测试替身仅在test目录，不进入APK，不替换应用TLS实现。

API34 x86模拟器实际覆盖安装，保留参考文件并构造SDK配置，联网权限为true，按架构停止且`networkProbeAttempted=false`；证据`emulator-report-v5-small.json`与APK摘要绑定。电脑另实际发出一次无账号、无原生签名的HTTPS控制请求，得到HTTP200／空正文（`desktop-control-v5.json`），不将空正文视为成功。v5的手机原生签名联网对照仍待用户回传，正式car.25未修改。

### 用户回传v5：签名请求返回媒体结构

用户回传API36／ARM64的v5真实联网对照：未登录、未由探针注册设备，基础模式290，参考文件校验及SDK初始化均成功。无安全头控制组HTTP200、正文0字节、360ms；原生签名组带6个安全头，HTTP200、正文21049字节、JSON解析成功，检测到1条媒体记录和播放信息字段，261ms；全流程869ms。无重定向，响应未截断，完整脱敏回传保存在`release/qa/qishui-sdk-init-probe/arm64-user-report-v5.json`。这是用户回传的单次顺序对照，不包含APK摘要、原始响应或签名值。

当前证据已从本地生成安全头推进到“独立Android实验包的带签名匿名请求可收到非空媒体JSON”。不能据一次顺序对照证明所有请求均受支持或签名是唯一影响因素。`numericCodes={}`仅表示预设候选根级数值键未命中；`playerInfoPresent=true`只表示检测到字段，不验证其中URL、时长、试听限制、加密信息或实际可播放性，也未排除字段值为空对象等情况。没有账号会话、音频下载和整曲实播证据，正式car.25不切源。

下一步应先对响应中的播放模型做有界、脱敏结构解析，确认有效资源描述、资源时长／试听区间与加密状态，再以用户主动授权的账号核验会员权益及实际播放。暂不要求重复已有离线测试，也不把HTTP200或媒体字段存在当成普通VIP整曲已经解决。

### v6播放模型脱敏诊断

在用户v5已收到21049字节媒体JSON后，本轮只核对静态字段并准备摘要探针，不要求用户发送原始响应。`NetTrack.playerInfo → player_info`、`NetPlayerInfo.videoModelString → video_model`有显式注解；相邻时长、preview、url_player_info等字段依据官方`LOWER_CASE_WITH_UNDERSCORES`策略列为导出候选，实际响应缺失时不补值。映射、转换边界与证据索引见`java-network/network-model-fields-v6.json`。

REA确认`PlayerInfo.stringToVideoModel`在解析失败时可能将完整模型拼入日志（`ev_af00e4d313c36c9b7128a595d8d4ecaca6336f106c3ec5a0de717e32afca65c5`）；NetPlayerInfo转换还可能清空模型或替换到期时间。因此v6直接在内存中对原始网络JSON做有界摘要，不调用这条官方转换路径，避免原模型被改写或写入报告。

播放模型字段依据`VideoRef.extractFields`（`ev_0b57fbd79c47b7727d34887d92efd120de89fd6b5af8ce78180b1657c845b96f`）及`VideoInfo.extractFields`（`ev_2f50dc63bcb8c8fc3c70fcedf1f1542155863add070c01e9ce0f5a45c6315666`）。后者Java反编译失败并回退Smali，不能描述为完整Java恢复。普通Android SDK仅对公开键名常量做交叉核对，`video-key-declarations.json`绑定classes11.dex摘要；它不是REA证据。原始DEX按单成员载体分析，未改写官方类或在本机执行其播放器。

v6保留同一曲目、请求字段及签名流程，只发一次签名请求，继续不登录、不下载或播放音频。新增最多4个播放器候选／每个8个资源摘要、128KiB模型字符串及遍历深度／节点上限。只输出数值时长与试听区间、资源大小／码率、白名单编码、原始encrypt标记及key_seed／PlayAuth等字段存在性。明文或普通Base64地址仅检查HTTP语法，不使用密钥、不解密、不访问地址，也不输出域名、路径、原始模型或任意字符串。`encryptionConclusion=not-inferred`保留未识别格式／缺少标记的不确定性，空player_info对象不再标为非空播放信息。

单位仍保留Raw：虽已确认业务`Track.duration`经/60000与/1000格式化（`ev_8bf0bc2f53eac2fda62326c6f30e9c1967b30df7fe2b1cad4b79177b0ef6eb3e`），以及`PlayerInfo.getDuration → DateUtilKt.h(int)`乘1000（`ev_76ccdb1113f642242895b5c04a83948df947bdf91f039b768ae8663075ccf283`、`ev_bd2ed54e78379d592d8894ee784715cf3f39614b7923515d483899029615ae24`），但未闭合原始NetTrack/preview到这些业务值的转换，不能一概将网络数值标为秒或毫秒。

交付`release/qa/qishui-sdk-init-probe/Qishui-Player-Model-Probe-v6-small.apk`：24991字节，SHA256 `fc11b5c71f18c99491a2b960fd71027448bf261b741fa5dacc55c5fac46d7b82`，同包名／versionCode6／仅INTERNET权限，覆盖旧包并复用原始参考文件。新增模型摘要测试先因字段未实现失败，再通过原始数值保留、敏感值隔离、空对象、错误JSON、未知格式、非法地址及上限检查；连同既有响应和内存HTTPS边界共15项测试通过。API34 x86模拟器实际覆盖安装、界面及配置构造通过，仍按架构停止，未联网请求媒体。证据为`build-report-v6-small.json`、`test-report-v6.json`、`emulator-report-v6-small.json`；用户ARM64媒体摘要仍待回传，未宣称地址可访问、资源可解码或整曲可播。

### 用户回传v6：匿名资源描述与试听区间对应

用户完整回传v6结果：API36／ARM64，未登录，原生签名请求HTTP200，JSON正文21088字节且未截断，一条媒体记录。曲目duration原值236620，preview.start为165312、preview.duration为60001，previewBitRateCount为3；video_model可解析，长度4940，video_duration为60、version为3，video_model_type为2。三个资源描述均包含可识别的HTTPS地址语法及备用地址、encrypt_info；没有输出地址／密钥，没有访问或解码音频。请求410ms，全流程673ms。关键字段摘录在`release/qa/qishui-sdk-init-probe/arm64-user-report-v6.json`；第一次截断消息不作为独立第二次测试计数。

这些时长数值的对应关系强烈支持“匿名响应描述约60秒试听片段”的判断，仍保留原始网络单位未完全闭合的限制；没有登录后的完整资源或实播证据。`encryptInfoPresent=true`不证明具体加密算法或所有音频字节均已加密，`keySeedPresent=false`和`playAuthPresent=false`也不证明明文。codec/format的missing-or-unrecognized表示当前摘要没有识别到受支持字段／值，不等于服务器资源损坏。`expire_time=0`不单独解释为有或无会员权益。

下一阶段应核验用户主动授权登录后的账号、会员和同曲资源变化，并补足实际加密描述／资源读取与播放验证。无需重复已完成的匿名离线和取流对照，正式car.25仍保持车机协议。

### v7登录会话互通实验准备

用户明确暂不方便USB，继续小包。已查明手机版只读身份/VIP入口为`GET /luna/me`，includes默认null（`ev_e223281de276117f47a67abe532ab22d7c4f8ede09e2456020f59e50ff48bbd3`）；官方账号监听器将`TTTokenManager.getXTTToken()`传入`MSManager.setSessionID`（`ev_6183cabc87a28ef02aa3197825ecf83e8509b7da6f5a5f6a37a35ed8a6d082a7`），不能拿用户ID或Cookie值替代。证据索引`java-network/android-account-readonly-paths.json`。v7明确测试新PC/Web扫码会话能否用于手机版接口，不冒充Android原生OAuth登录，不改SDK账号上下文。

手机先在AndroidKeyStore生成接收密钥，回传公钥和2小时有效的一次性请求号；电脑完成新扫码并再次核验PC账号后，才通过内存stdin生成AES-256-GCM密文。AES密钥以RSA-OAEP封装，主摘要SHA-256、MGF1摘要SHA-1按[Android官方说明](https://developer.android.com/privacy-and-security/cryptography#oaep-mgf1-message-digest)显式指定。文件由当前APK的签名身份签署，手机用自身安装证书验签，检查设备／请求绑定和10分钟有效期，并先持久化消费状态防止重放。明文票据不经聊天、文件或本机HTTP输出；手机只在本次检查内存中使用。

手机导入后先读取/luna/me，用加盐ID摘要与已核验来源账号比较，只输出匹配、VIP布尔和受限状态信息；明确错误或不匹配时停止。通过后才查询同一曲目模型。模型摘要另补`encrypt_info.encrypt`严格布尔及spade_a/kid存在性，不输出值、不猜加密算法（见`encrypt-descriptor/descriptor-findings.json`）。不下载或播放音频。

交付`release/qa/qishui-sdk-init-probe/Qishui-Login-Probe-v7-small.apk`：33183字节，SHA256 `46e14dec84fb52b6792c1c3d22a8546e366112351789769527c16ad0a29619e5`，仅INTERNET权限。31项JVM测试通过；API34模拟器实际完成接收信息生成、电脑签署合成票据、系统文件选择器导入、KeyStore验签解密，并在x86边界停止、没有访问账号。文件仍有效期内再次导入被拒绝。证据`test-report-v7.json`、`emulator-report-v7.json`。合成票据及电脑导出测试类未打进APK。

独立只读审查发现电脑端来源账号校验未同时检查HTTP和冲突状态码；已先复现再修复为HTTP2xx、至少一个明确成功码且所有已识别码均成功，失败清空旧身份。新增9项纯内存来源账号回归通过，审查者复核P2已闭合。真实二维码尚未创建，等待用户手机接收信息后才开始新授权；真实PC/Web会话能否用于手机版接口、会员资源及实播仍未验收，正式car.25保持不变。

### 2026-11-11：新扫码会话已核验并生成设备绑定登录文件

用户回传v7接收信息后，独立校验RSA2048公钥摘要、请求schema及有效期均通过。启动全新隔离PC/Web会话；用户用官方App扫码并完成平台要求的2046安全验证，服务端随后签发新会话。导出过程再次以同一Cookie来源请求PC账号资料，HTTP及业务状态和有效身份校验通过，生成3689字节的设备绑定密文；发送方证书与v7 APK签名身份一致，接收公钥摘要及一次性请求号匹配。没有输出Cookie、用户ID或签名值。

安全回执保存在`release/qa/qishui-sdk-init-probe/login-export-receipt-2026-11-11.json`，密文仅在本机忽略目录交付并有10分钟导入期限。PC/Web账号核验通过不代表手机版接口接受；下一步仍等待用户手机导入后的/luna/me身份与VIP结果、同曲媒体模型和后续实播验证。

### 2026-11-11：v7身份核验失败及账号模式更正

用户回传v7：设备绑定登录文件验签／解密通过，API36／ARM64的MetaSec初始化和六安全头生成通过；带导入Cookie的`GET /luna/me`收到HTTP200、165字节JSON，status_code为1000006、无profile，探针正确停止，媒体请求数为0。关键字段在`arm64-user-report-v7.json`。这证明本次PC/Web会话互通未验收，不证明所有Cookie方案都不可用，也未确认该业务码的官方语义。

用户进一步说明主要通过官方App看广告免费听歌，会员状态未独立核验。已更正README、车机说明、需求记录及前期核验说明：撤回“已确认普通VIP账号”的前提，不再据本案例比较普通VIP／SVIP。接入验收改为先确认有效账号，再核对实际广告完成后发放的权益及对应播放能力；不构造、伪造或跳过广告／会员凭证。

静态补证（`token-contract-v8`）确认X-Tt-Token来自TokenObject.token，MFA另有独立头，Cookie随原headers保留；getTokenObject/loadData仍委托仓库，未证实PC Cookie的转换路径，不能把Cookie值改名作原生token。官方抖音授权成功分支将Bundle.auth_code交给ssoWithAuthCodeLogin，已定位POST /passport/auth/login/，并未实施该授权或宣称独立包已具备其注册条件。

电脑无账号、无原生签名的同一/luna/me控制请求返回1000016／183字节；与手机v7的签名／传输不同，不是单变量对照。整数静态值及12个DEX整数引用检索未建立1000006语义，不将它命名为会员错误。旧PC会话已按原20分钟期限自动关闭，不读取或重放历史凭据。

### v8原生出码入口检查准备

已核验原生SDK的IBDAccountSpecialApi与BDAccountSpecialApiImpl、GetQRCodeJob、CheckQRCodeStatusJob：发码为GET /passport/mobile/get_qrcode/；轮询为GET /passport/mobile/check_qrconnect/。Get参数为非空service/extra及scene，Check另有非空token；短重载默认scene=0、extra/extend=null，service仍由调用方传入。原生QR挑战token不能当作X-Tt-Token。证据索引`native-sso-http-v8/native-qr-findings.json`，短重载补证`ev_84af66a0534bf7cb3ec0522ec15e78df3f2129828838038c4eb6b6b76a8be3f4`、`ev_057f0e55535bb821dc2e37cea8bca1033025c1d579c3c73d1ebd181d07ec3405`。

仅匿名验证网页SDK/Passport同时使用8478的网页入口，HTTP200但出码被拒绝code16，未要求用户授权、未导出会话，检查后关闭4399服务。电脑对原生路径scene0／未填service的无原生六头探测返回HTTP200、data.error_code4044，无二维码或挑战；错误文字只归类为application-context，不输出原文，不据此宣称手机入口被禁。记录`native-aid-entry-check-v8.json`、`native-qr-entry-control-v8.json`。

v8只在真机MetaSec上下文中补一次原生出码GET，加入六个安全头及SDK公开元数据sdk-version=2（`ev_692055a3aa4214be3df57d9ffc2247856a32200242567f9f4face718ef9de1af`）和passport-sdk-version=60651。使用参考App静态Passport默认host，未复现完整账号SDK初始化、service业务值或设备注册，保留requestContextComplete=false；此轮不登录、不轮询、不显示或输出二维码挑战，不导入旧会话，也没有删除旧文件的签名／一次性／时限校验。

交付`release/qa/qishui-sdk-init-probe/Qishui-Native-QR-Entry-Probe-v8-small.apk`，33183字节，SHA256 `464128bc4dcf58bfeb97e84503fefaeca8c57d418d33fd8f4ca8551895be3ee0`。构建、签名、仅INTERNET权限及无整包参考嵌入检查通过；35项JVM摘要／加密／内存网络测试及9项来源账号门禁回归通过。API34 x86模拟器实际覆盖安装、读取缓存、配置构造并按架构停止，未请求账号或原生出码。证据`build-report-v8-small.json`、`test-report-v8.json`、`emulator-report-v8.json`；真实安卓出码及登录仍待用户结果。

### 网络装配静态记录（既有结果）

REA已确认默认provider传入`RetrofitUtils.createRetrofit`，`SsRetrofitClient.newSsCall`按URL及`force_use_okhttp`选择传输；`isCronetClientEnable()`且未强制OkHttp时走Cronet，否则走`SsOkHttp3Client`（`ev_6c37d6e3805e4b4a9c306460cc69f193b92e15e311f0f0813a924ea5f89792c2`）。

`OkHttp3Builder.build(boolean)`在新建client时明确添加`OkHttp3SecurityFactorInterceptor`（`ev_ef1f6a6c934e655427260495d9261859e4bd4780abd7964b6be68aea347176ea`）；已有缓存直接返回，之后还允许builder hook修改配置。已观察`SsOkHttp3Client.newSsCall`创建`Ok3SsCall`，但builder实例来源、具体call获取client的完整边及Cronet监听器装配仍待补证。该静态证据说明安全因子确有接入网络构建流程，不能证明所有歌曲请求无条件走此拦截器或服务器会接受签名。详细证据索引为`java-network/findings.json`。

## 截图中的多尺寸卡片墙

截图最符合官方Bravais集合墙：100首以上使用001起的三位编号；Lattice也复用相同墙面模板，但初始序号通常两位。官方基线的`components/wall/blockTemplates.ts`采用12×8块、每块12张卡、四套模板及镜像选择，形成稳定的多尺寸矩形拼贴，不是每次拖动随机改尺寸。

car.7提交`0832788f0b029bb645158e7466becccd48f070e7`确实删除Bravais、Lattice及共享墙面引擎。当前四向墙与纵向网格均属于grid suite，改变拍立得外观或卡片比例不能恢复该拼贴布局。恢复建议是作为可选界面、默认仍保留轻量；完整官方布局或减少动效的多尺寸外观范围已向用户询问，当前尚未选定，car.17不宣称已恢复。
