# 2022 款驱逐舰05启动问题与诊断版

本文记录 car.3 的诊断交付。后续 car.4 已新增实际兼容修复和平台通道，当前状态见 [car.4 验证记录](android-compatibility-2026-10-30.md)；下文“尚未修复”等表述属于 car.3 的历史状态。

用户反馈：2022 款驱逐舰05 120km，安装 GitHub 发布的 car.2，车机一直停在黑色 Logo 页面，手机可以正常打开。**尚未取得实车的 Android／WebView 版本与日志，不能直接认定车机就是模拟器的 WebView 74。**

## 已确认的代码问题

- car.2 的初始化失败只进入控制台日志，用户无法从 Logo 页面看到失败原因。
- 使用发布的 car.2 在 Android 10 / WebView 74 模拟器复现了停在 Logo：主脚本 `main-C5issSkF.js` 报 `SyntaxError: Unexpected token =`，React 根节点没有挂载。已发布入口包含逻辑赋值语法，V8 官方说明它从 [Chrome 85](https://v8.dev/features/logical-assignment#logical-assignment-support) 开始支持；当前前端完整构建目标仍为 Chrome 111，不能把语法门槛当作完整界面支持范围。
- 手机可以打开，只能证明该手机上的环境可用，不能替代实车内核与系统行为验收。

## car.3 的用途

这是**启动诊断版，尚未修复旧内核兼容**。没有更换浏览器引擎，没有加入新依赖或权限，也没有执行系统组件更新。

安装包：`Folia-Car-0.7.23-car.3-startup-diagnostics-debug.apk`，20,845,771 字节，versionCode 3；构建代码提交 `4712c359f900a7e78f99fa9db9c6718f0b1cf2f3`。SHA256：`4402973cfbf88042d04a32cdfa3c7462ef9a4c6f69d82a0e0106275f3e3b0afc`。开发签名与 car.2 相同，可以覆盖安装。

- 从当前 WebView 实例读取 Chromium UA，并显示系统实际选择的提供者及其版本。不会把厂商自定义的包版本直接当作 Chromium 版本。
- 已知无法解析入口语法的 Chromium 85 以下版本先显示原生诊断；其他版本继续尝试现有启动流程，并非承诺已经兼容。
- 网页可响应检查但约 30 秒仍未进入主界面、或启动遮罩仍在时，显示原生诊断，允许继续等待或重试。
- 原生页面显示应用版本、Android、WebView、设备型号与 CPU ABI。只有点击“复制设备信息”时才写入剪贴板，不自动发送诊断数据，也不清除用户设置和音乐数据。
- 取得实车诊断信息后，再决定需要降低编译目标、补运行时能力，还是排查初始化流程；本轮没有假定升级车机系统即可解决。

## 汽水音乐为什么没有入口

官方代码注册了汽水音乐，但 `src/services/onlineMusic/qishui/qishuiTransport.ts` 的可用性条件是 `window.electron.qishuiRequest`。现有 APK 没有这条 Electron 桌面通道，因此汽水处于不可用状态，并非本轮删除了平台。

Android 现有协议构建只接入网易、QQ 和酷狗。汽水还需要对应的 Android 网络、签名、登录和会话接入；直接显示入口不能让这些功能工作。**car.3 仍未接入汽水音乐。**

## 验证记录

- 修复前：`test/manual/androidStartupDiagnostics.mjs` 对发布的 car.2 失败，页面没有实际版本诊断信息。
- Android 10 / WebView 74：car.3 原生诊断显示实际内核版本，复制按钮的真实点击执行成功，界面明确标注“尚未修复旧内核兼容”。
- Android 14 / WebView 113：car.3 仍进入原有 React 主界面，原生桥正常。
- 最终安装包在该新内核上正常启动超过 30 秒，没有误触发诊断提示。
- 故障注入：仅在隔离的 Android 14 AVD 中移除 React 挂载点，约 30 秒后出现原生启动诊断与“继续等待”按钮。此项验证回退路径，不作为实车根因证据。
- 76 项 Android 前端测试、23 项原生单测、类型检查、APK 构建及 lint 通过。

原始证据保存在本地忽略目录 `release/qa/2026-10-30/`。实车仍需安装诊断版，将页面中的 Android／WebView 信息反馈后才能继续确认根因。
