# Android 旧内核与全平台接入实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans 按任务实施；独立文件范围可按已启用的并行代理流程执行。

**Goal:** 不依赖用户安装诊断包，在旧 WebView 模拟器验证真实启动和播放，并补上官方平台的 Android 宿主能力。

**Architecture:** 保留官方 React、Omni、协议包与现有 Media3。Android 单独降低编译目标并补缺失标准能力；汽水和波点复用现有 npm 协议，在原生持有的私有、按需启动的无界面 WebView 上下文运行，凭据通过 Keystore 加密保存。Spotify／YouTube 使用用户已接受的官方移动端方式，明确与原生音频的能力区别。

**Tech Stack:** Capacitor 8、Java 21、Android SDK 36、Vite、esbuild、Lightning CSS、现有平台协议包与密码库；必要标准库／分词 polyfill。

## 已确认的范围与约束

- 仅使用 `main` 和 `D:/other_project/folia-car`，保留用户修改、官方历史及 upstream。
- 官方七家：网易、酷狗、QQ、汽水、波点、YouTube Music、Spotify；另含 Navidrome 和本地音乐。
- 用户不方便安装测试包；先由开发机的 Android 10 / WebView 74 与 Android 14 / WebView 113 完成验证。
- 入口显示不等于功能完成；每项分别记录搜索、授权、目录和播放证据。
- 用户已接受 Spotify 官方 App 联动、YouTube 官方前台播放器；它们不作为 Media3 原生后台音频。
- Spotify Client ID 暂无，用户已允许先继续其余实现；不能使用 Spotify 自有桌面 Client ID冒充本项目授权。
- 不读取其他应用凭据，不绕过受保护音频，不降低 TLS 校验，不伪造登录／播放成功。

## 采用的实现与必要性

- 旧内核使用兼容编译和有针对性的标准能力补齐。现有脚本包含旧内核无法解析的语法、顶层 Intl.Segmenter 和模块 Worker，单改诊断阈值不够。继续使用现有内核可保持单 APK 和官方 UI；更换内核或重写界面代价更大。
- 汽水、波点已有协议实现，重写协议会破坏同步目标。根页面还有主题／模组代码，不能把原桌面私有票据和签名密钥直接变成根页面可读对象。因此新增私有协议宿主，使用现有 Android WebView 能力，只运行本包协议资源，不加载界面或外部脚本。
- 波点实际需要 GET+JSON body：删正文返回400，改POST返回500，保留原请求才能进入权限业务。原生传输必须真实保留方法和正文，不跳过验证。
- Spotify 的 Android 联动与 YouTube 的前台播放按各自真实机制接入；不制造给 Media3 的假流地址。

## 文件所有权与接口

- Root：旧内核入口／polyfill、Vite/worker/CSS构建、私有协议宿主 JS glue、`dev/android/buildPlatformApis.mjs`、NativeBridge 类型、YouTube／Spotify官方路由及最终集成。
- 汽水 worker：`src/android/online/qishui/**`、汽水 transport、对应测试。
- 波点 worker：`src/android/online/bodian/**`、波点 transport、对应测试。
- 原生 worker：`FoliaCarPlugin.java`、`MusicHttp.java`、私有协议宿主与加密会话 Java、必要 Gradle HTTP 依赖及原生测试。不得改 `MainActivity.java` 的旧内核入口策略（root负责）。

公共根页面 Native 方法：`requestPlatformMusic({ provider: 'qishui' | 'bodian', operation: string, params?: object }) -> Promise<{ok:true,data:unknown}|{ok:false,error:{code:string,message:string,stage?:string,upstreamCode?:string}}>`。

私有上下文 Native 对象名：`FoliaProtocolNative`，仅添加到私有 WebView，根页面不可见：

- `readState(provider): string`，返回 `{deviceId, session, revision}` JSON，仅供协议上下文。
- `writeState(provider, stateJson): string`，同步加密保存；成功返回空字符串，失败返回安全错误句子。不得静默明文保存。
- `requestHttp(requestId, provider, requestJson): void`，异步原生 HTTP；JS 通过 `window.foliaProtocolHttpResult(requestId, responseJson)` 收到 `{status,headers,data,url}`，data为base64；失败为 `{error:{code,message}}`。
- `ready(): void`、`complete(jobId, packetJson): void`。原生调用 `window.foliaProtocolRequest(jobId, provider, operation, paramsJson)`；不传入任意第三方脚本。

固定协议资源：APK `public/platform-host/host.js`；私有页面 origin `https://folia-protocol.localhost/`，禁止普通网络、文件、content和外部导航。

## 任务与验收

- [x] **旧内核实际兼容**：先保留 car.2 的 SyntaxError 失败证据；用临时兼容产物在旧容器探针定位缺失 API，然后添加最小构建／polyfill；验证界面、真实目录导入、播放、歌词、暂停、后台切歌与旋转；现代内核做回归。
- [x] **私有协议原生宿主**：先写 GET 正文、域名、会话加密和无明文回退的失败测试；实现按需宿主与请求排队、超时／销毁、结果隔离；无已存会话的 login_status 不分配协议 WebView。
- [x] **汽水**：先测试 Android 分派与包的真实操作、CSR/ECDSA 互操作、账号revision、加密音频拒绝；复用0.2.2包，仅做汽水作用域 crypto适配；匿名搜索和二维码真实请求，完整账号授权不能用fixture冒充。
- [x] **波点**：先测试 GET 正文保真、响应事件／压缩、Android分派与登录状态；复用0.1.2包，匿名搜索及签发音频探针，未获权限时保持真实错误。
- [ ] **YouTube官方前台模式**：复用公共目录／搜索可用部分，实际官方播放器或官方App播放，暂停原生引擎避免双声；不宣称后台独立音频或未完成的私人账号库可用。
- [ ] **Spotify官方联动**：用户已决定暂缓；本轮不加入不可用的授权入口或 App Remote 依赖，不使用 Spotify 自有 Client ID。取得本项目标识后再实施与验收。
- [x] **网易／QQ／酷狗／Navidrome／本地回归**：保证新适配没有改变原通路；Navidrome采用官方公开只读 demo（不写入），完成真实 HTTPS／Range／Media3 实播，未以 mock-null 冒充。
- [x] **最终交付**：针对改动运行类型、单测、网页／APK构建及lint；只在完整构建成功后取包、验签、核对SHA256；发布实际功能测试版，逐平台列出通过与未通过事项。

## 重点审查

1. polyfill 必须早于业务模块求值；Worker与私有协议上下文也必须满足实际内核能力。
2. 旧 CSS 的颜色／层叠／变换不能只靠JS语法通过推断布局可用。
3. 私有上下文的session、票据、私钥不进入公开桥结果／日志；退出和账号切换不接收旧会话结果。
4. 波点 GET body、压缩、重复响应头、超时和错误保持真实语义。
5. 官方前台／外部播放与原生音频的焦点、状态、关闭和后台限制不能伪装成同一条音频流。

## 2026-10-30 执行结果

实现与验证细节见 [car.4 记录](../../car/android-compatibility-2026-10-30.md)。旧内核交互结果有模拟器 GPU 参数条件，不能标为原始 GPU 路径或实车通过。YouTube 已打开官方前台页面并验证退出停止及切回 Media3，但视频仍缓冲，实播保持未通过；Spotify 按用户决定暂缓。当前检查、验签与发行说明已准备，发布结果以 GitHub Release 为准。

交付完成：[私有 GitHub Release v0.7.23-car.4](https://github.com/weisun23/folia-car/releases/tag/v0.7.23-car.4) 已发布为测试版；APK 与 SHA256 两个附件的服务端 digest／字节数均与本地一致。应用源码 e999036c，发行说明明确保留 GPU、账号、YouTube 实播与实车限制。
