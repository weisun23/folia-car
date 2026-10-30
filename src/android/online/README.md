# APK 内在线音源适配

保留 `Omni → 平台 provider → 平台 transport` 调用路径。Android 分支在 APK 内执行官方 Folia 已锁定的接口库，直接访问对应音乐平台，不依赖公共第三方 API 后端或用户自建服务器。普通 Web 与 Electron 仍使用原有路径。

## 当前 car.5 通道

| 平台 | Android 执行方式 | 验证边界 |
| --- | --- | --- |
| 网易、QQ、酷狗 | `dev/android/buildMusicApi.mjs` 构建协议，`nativeHttp.ts` 传输原始字节 | 保留既有通路，下面的 2026-10-28 记录属于这三家 |
| 汽水、波点 | `dev/android/buildPlatformApis.mjs` 构建 `platformHost.ts`；平台目录复用锁定协议包，经 `FoliaCar.requestPlatformMusic` 在按需启动的私有 WebView 执行 | 匿名搜索、二维码签发／生成／取消已实测，真实扫码、私人曲库及会员音频未验收 |
| YouTube Music | `ytm/protocol.ts` 提供公开目录通道，控制标识交给原生官方前台播放器 | 官方页面加载、退出停止及返回 Media3 已验证，视频停在缓冲，未实播通过；不提供 Google 登录、私人歌单或独立后台音频 |
| Spotify | 按用户决定暂缓，尚无本项目 Client ID | 当前不可授权，没有使用 Spotify 自有 Client ID 或添加虚假的可用入口 |

汽水、波点的会话与签名私钥仅存在于私有协议上下文，由原生 Keystore／AES-GCM 保存，根页面没有会话读取接口。退出或账号切换后，旧请求与迟到二维码结果不能恢复会话；受保护的加密音频不能作为可播放地址返回。该存储方式与下面三家既有的 WebView 私有存储分别维护，不能笼统宣称所有平台均使用 Keystore。

car.5 补齐 QQ 新 RPC 的 fetch 函数引用注入，修复私有宿主主文档拦截与汽水播放信息 GET 白名单；匿名汽水 Native Media3 实播已通过，真实账号和会员权限仍待验收。最新经过见 [car.5 反馈修复记录](../../../docs/car/car5-feedback-2026-10-30.md)，旧内核 GPU 条件仍见 [car.4 记录](../../../docs/car/android-compatibility-2026-10-30.md)。

## 网易、QQ、酷狗的既有协议通道

`dev/android/buildMusicApi.mjs` 仅在 `FOLIA_ANDROID=true` 时编译真实接口模块。网易、酷狗保留上游 module/request/crypto；QQ 使用其官方 serverless 出口。平台 Cookie 和会话存储沿用现有 provider 键；QQ 的封装密钥首次随机生成并持久化到应用 WebView 私有存储，不内置公共密钥或用户凭据。没有声称这等同于 Android Keystore 加密。

`nativeHttp.ts` 调用 `FoliaCar.rawMusicRequest`，正文与响应以 base64 保真传递，Cookie 通过显式请求头和逐条 Set-Cookie 处理。这样可以读取网易 xeapi 的“JSON Content-Type + 加密二进制”响应，避免 CapacitorHttp 按 JSON 强制解码导致的数据损坏。原生端限制 HTTPS、平台域名、响应容量和重定向；不会自动携带全局 WebView Cookie。旧接口的 HTTP URL 在边界升级为 HTTPS。

## 2026-10-28 核验记录

- 本功能单测覆盖原生传输、参数、凭据、错误、设备重注册与 Node 原生密码学差分。测试替身不代表平台账号登录成功。
- `test/component/androidOnline.spec.ts` 在真实 Chromium 中导入 Vite 最终 ESM 产物，离线执行三家协议模块，捕获 dummy Cookie/Referer/User-Agent 进入原生桥，并验证网易登出及公开动态听歌记录路由。它先复现浏览器动态 require、受限头丢失及路由遗漏，再验证修复；没有把离线夹具当作真实登录。
- 同一浏览器协议 bundle 在 Node 中用真实 HTTP 请求代替原生桥接，探测得到：网易搜索及歌词 code=200；游客注册曾返回 200/400，免费歌曲成功取得完整播放地址且无试听标记；网易二维码 key 返回 200。
- QQ 搜索曾返回正常歌曲，也多次被上游 2001 拒绝，接口库如实返回 502；QQ 的公开歌词 musicu 请求 code=0 且包含歌词。官方 serverless 播放要求登录，游客请求不视为播放成功。
- 酷狗设备注册、二维码 key、搜索均返回成功；用真实歌曲 hash 找到歌词候选并成功解码 KRC。测试歌曲的播放地址受平台权限限制，没有把空 URL 记作成功播放。
- 上述网络探测没有使用用户账号，没有验证扫码确认、私有歌单、收藏写入、会员歌曲、会话续期或 Android 真机网络链路。

## 明确限制

网易收藏/取消收藏歌单依赖上游易盾 v2 的 jsdom 环境，Android 首版明确报不支持。其他需要该验证的操作同样不会生成伪 token。解锁音源不在 APK 支持范围。平台拒绝、无权限、空播放地址和断网均沿原错误处理链反馈，不伪造成功或空歌单。

构建适配保留包源码和许可证，并只替换宿主能力。额外处理了上游 QR 检查 catch 引用失效局部变量的错误传播，以及上游日志输出设备指纹明文的问题；没有改写平台协议或账号权限。
