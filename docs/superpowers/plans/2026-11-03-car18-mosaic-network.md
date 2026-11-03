# car.18 实施计划

> 执行使用superpowers:subagent-driven-development或superpowers:executing-plans，逐任务实现与验证；用户已确认本轮范围，不重复询问默认布局或汽水协议。

**目标：** 加入可选的随机多尺寸卡片墙，并消除其他已确认的原生HTTP交付遗漏。

**架构：** 复用官方静态分块模板，在现有Android曲库surface内切换专用拼贴渲染器；继续使用同一集合资源、操作回调、缓存、门控与返回宿主。音源审计独立执行，只在既有来源边界复用正规化函数。

**技术：** 现有React、TypeScript、Framer Motion、缓存hook和Vitest／Playwright／Android工具，无新依赖。

**规格：** `docs/superpowers/specs/2026-11-03-car18-mosaic-network.md`。

## 共同约束

- main单分支；保留已有修改与所有`@note`，不读真实账号材料、`.env.local`或`.dev-credentials`。
- 汽水保留车机协议，不继续手机版接口或REA实验；不恢复无关桌面功能。
- `android_library_view`默认wall，旧wall/grid选择不变，mosaic使用相同本机持久化策略。
- 不全局开放HTTP，不降证书校验，不改变本地／Navidrome来源；不丢音质／试听元信息。
- 不在AVD运行时并行大构建／大测试，不让不同执行者同时编辑同一文件。

## 重点检查

1. 追加／重渲染不能让既有卡片跳位；筛选仍按现有逻辑展示命中项，不打乱数据相对顺序。
2. 小卡、长歌名、横竖切换、键盘短窗仍可点且无重叠。
3. 真实拖动和惯性应暂停封面补图，隐藏释放门控并保留已解码图。
4. 轻量默认、已有选择与新选择重启后正确，模式间不泄漏布局副作用。
5. 在线下一首正规化后仍命中原音质、试听与片段元数据，用户LAN不变。

## 任务一：音源审计与确定遗漏

文件：`src/android/playbackBridge.ts`、相关原生下一首及Omni回归测试。

- [x] 按平台核对provider输出、主播放和Native下一首路径，记录未验证范围。
- [x] 先红复现酷狗下一首HTTP遗漏，再复用已有`toPlayableAudioUrl`。
- [x] 断言真实Omni元数据及Native缓存身份保持，验证私有服务器不被改写。
- [x] 聚焦测试、类型检查及diff检查；将旧酷狗样例证书问题明确记录。
- [x] root审查实际差异并统一纳入构建。

## 任务二：拼贴布局、设置与接入

文件：`src/library/suites/grid/shared/AndroidMosaicWall.tsx`及同目录必要纯布局文件、`AndroidCoverGrid.tsx`类型导出、`collection/GridView.tsx`、`directory/GridMap.tsx`；若首页还有直接网格接点，只修改必要一处。设置为`src/stores/useHomeLayoutSettingsStore.ts`、`src/components/modal/settings/pages/HomePage.tsx`和人工locale。

- [x] 先补纯布局回归：官方块覆盖、稳定镜像、追加前缀、间距／零交叠和可见索引有界。
- [x] 最小复用官方静态模板与现有Gallery props实现四向拼贴；保留出处和版本，不恢复重排／翻牌依赖链。
- [x] 复用封面hook、motion门控与当前操作回调，补拖动抑制点击、定位、隐藏释放回归。
- [x] 加入mosaic配置和文案，保留默认／旧键；更新已有Native墙面与设置测试。
- [x] 聚焦单测与类型检查后释放源码供root统一审查。

## 任务三：集成、实际界面与发行

- [x] 审查两个独立变更的代码与规格符合度，修复确定问题。
- [x] 使用现有单一浏览器服务器，测试三种模式、真实四向拖动、图片缓存／隐藏返回、横竖／短窗；截图核验多尺寸形态和边界。
- [x] 停止重负载测试后构建Android，核对版本／包名／v2测试证书；在项目旧内核AVD验证设置持久化与拼贴拖动。
- [x] 更新中文README与逐源检查记录，私有Release发布APK和SHA256，验证标签指向实际源码及服务器附件摘要。

## 实施裁定

- 采用官方静态模板接入当前Native曲库，而非恢复完整Bravais依赖链：当前需求是多尺寸卡片墙配置，独立suite中的翻牌／重排／旧播放页不是必要内容，复用现有端口和缓存可保持范围最小。
- 筛选结果可按现有GridView规则紧凑呈现；“不跳位”限定于补页及仅渲染更新，不要求单个搜索命中留在数百张卡之外的旧坐标。
