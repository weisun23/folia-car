# `src/` 代码地图

这份文档只回答“功能应该先去哪里看”。先找第一入口，再沿一层 import/call chain 追实现；不要因为 `src/App.tsx` 是主入口就全文阅读它。

## 启动与渲染入口

Android APK 先从 `android/bootstrap.ts` 加载旧内核标准能力、分词和经典 Worker 适配，再进入下列官方入口；网易／QQ／酷狗、汽水／波点及 YouTube 的不同宿主路径见 [Android 在线音源说明](android/online/README.md)。普通 Web／Electron 仍直接使用下列入口。

```text
src/index.tsx
  -> 安装 Buffer 与 visualizer frame-rate limiter
  -> src/bootstrap.tsx
       -> index.css / i18n
       -> App.tsx
```

`src/bootstrap.tsx` 直接挂载 `src/App.tsx`。car.6 已删除 OBS、远控、外部舞台和电脑快捷键；car.7 继续删除重效果、混音分析与重复曲库，保留主题配色及正常播放。

car.9 的 Android 固定入口在 `android/CarNavigation.tsx`，布局在 `android/car.css`；设置导航聚合为五类并兼容旧锚点。HiFi／mpv、模组、Ponder／教程、社区入口和歌词导出已删除。普通音频、歌词解析、缓存、AI 配色主题、Navidrome 与同步保留。

car.10的返回在 `android/backNavigation.ts`／MainActivity，空闲显隐在 `android/useCarIdleControls.ts`；封面网格为 `library/suites/grid/shared/AndroidCoverGrid.tsx`，缓存hook为 `hooks/useAndroidCachedCover.ts`。集中播放栏为 `components/floating-player/CarPlayerControls.tsx`，AI配置／协议为 `android/aiSettings.ts`／`aiClient.ts`与原生EncryptedAiSettings。15歌词／7背景沿原registry按需加载；Native选项只绘制glyph。

car.11的旧核转场兼容位于 `components/visualizer/styleTransition/layerTransition.ts`，GPU能力与提示回退位于 `android/visualizerSupport.ts`；设置遮挡时主Renderer卸载、Diorama按需绘制。窗口可见区／48px触控／手机页签布局仍集中在 `android/car.css`，短窗封面按列表实测高度紧凑展示。逐页脚本见 `test/manual/androidCar11Pages.mjs` 和 `androidCar11Styles.mjs`；验证条件见 [car.11记录](../docs/car/car11-validation-2026-11-01.md)。

car.12的设备浏览方式在 `stores/useHomeLayoutSettingsStore.ts` 的 `androidLibraryView`，首页沿用GridMap、集合沿用四向hex网格；grid保留AndroidCoverGrid。Android设置容器仍复用SettingsModal，但呈现完整页面，首页保留会话并暂停不可见绘制／封面排队；Map本地层接入既有原生返回入口。详见 [car.12记录](../docs/car/car12-settings-wall-2026-11-01.md)。

car.13的OPFS图片MIME恢复位于 `services/binaryAssetStore.ts`；Android播放页返回保留策略位于 `components/app/presentation/buildHomeSurfacePresentation.ts`，隐藏封面排队通过现有isInteractive→paused传到 `hooks/useAndroidCachedCover.ts`。原生单次唤醒绘制在MainActivity，不重载网页；小米白屏仍待真机确认，详见 [car.13记录](../docs/car/car13-phone-regression-2026-11-01.md)。

普通应用的主要装配关系：

```text
App.tsx
  -> AppShell（窗口 chrome + audio 节点）
  -> Home（GridViewOverlayHost + Grid3D）
  -> VisualizerRenderer（15种歌词／7种背景按需加载，旧GPU明确提示后回退）
  -> AppOverlays（搜索、浮动控制、debug；car.8 已补回挂载）
  -> PlayerPanel（UnifiedPanel 的 app-level model）
  -> AppDialogs（设置、歌词匹配、替代歌曲、toast 等）
  -> CommandPalette / ThemeQuickEditorHost
```

`App.tsx` 是历史大型编排文件。新功能优先放到下列相邻目录，通过 model/builder、hook、store 或 service 接入，不要继续复制大段 JSX、请求和副作用。

## App-level 目录

| 功能 | 第一入口 | 继续看 |
| --- | --- | --- |
| 应用壳和窗口行为 | `components/app/AppShell.tsx` | `TitlebarDragZone.tsx`、`WindowControls.tsx` |
| 首页 | `components/app/Home.tsx` | `home/buildHomeModel.ts`、`library/app/GridViewOverlayHost.tsx` |
| Player panel | `components/app/PlayerPanel.tsx` | `player-panel/buildPlayerPanelModel.ts`、`createQueueMutations.ts` |
| overlays | `components/app/overlays/AppOverlays.tsx` | `buildAppOverlaysModel.ts`、`search/*` |
| dialogs | `components/app/dialogs/AppDialogs.tsx` | `buildAppDialogsModel.ts`、`buildSettingsDialogModel.ts` |
| Home 导航和 surface | `components/app/home/*` | `gridViewCollectionAdapters.ts`；本地 / Navidrome 首页在 `library/suites/grid/home/` |
| 定位正在播放的歌 | `components/app/playing-song-locator/playingSongLocator.ts` | `locatePlayingSongOnPage` 定位当前页卡片；`locatePlayingSong` 回到队列来源歌单。请求与来源状态在 `stores/usePlayingSongLocatorStore.ts`；曲库页由 `library/suites/grid/collection/GridView.tsx` 回答。本地和 Navidrome 集合加载由 `library/app/GridViewOverlayHost.tsx` 管理。 |
| 首页“探索”分页 | `components/app/home/explore/ExploreSurface.tsx` | `library/core/home/homeSources.ts` 控制页签可用性；网格首页 `Grid3D.tsx` 挂载。`stores/useExploreFeedStore.ts` 管理平台推荐，`ownSections.ts` 与 `recentPlays.ts` 管理本地播放历史。 |
| 播放恢复和 URL | `components/app/playback/restore/*` | `restorePlaybackSource.ts`、`createOnlineRecoveryController.ts` |
| 搜索 | `components/app/search/SearchWorkspace.tsx` | `SearchResultsList.tsx`、`searchTrackActions.ts` |
| app-level 导航 | `components/app/navigation/*` | `createLocalLibraryNavigation.ts`、`createPanelNavigation.ts` |
| 展示派生 | `components/app/presentation/*` | style、visualizer theme、player flags、debug snapshot |

## UI / 状态 / 数据层

### Components

- 基础/遗留展示组件：`src/components/*.tsx`，例如 `UnifiedPanel.tsx`、`FloatingPlayerControls.tsx`。
- 集合浏览（Library）：`src/library/core/` 管理账户与数据契约，`suites/grid/` 提供唯一触控界面，`app/` 装配。旧 suite 值回退 grid。
- 本地库实体编辑：`src/components/local-library-entity/*`。
- 命令面板：`src/components/command-palette/*`。
- 设置和业务弹窗：`src/components/modal/*`、`src/components/modal/settings/*`。
- 右侧 panel tabs：`src/components/panelTab/*`。
- 复用对话框、列表和选择器：`src/components/shared/*`。

### Hooks and stores

- 播放桥接：`usePlaybackAudioBridge`、`usePlaybackTransportController`、`usePlaybackQueueController`、`usePlaybackInteractionBridge`、`usePlaybackUiEffects`、`usePlaybackVisualizerBridge`。
- 本地和在线库：`useLocalLibraryCatalog`、`useNeteaseLibrary`、`useAccountReads`、`useOnlineProviderPlatform`；在线账户的扫码登录、选平台、切换确认与登出在 Library Core 的账户 controller（`library/app/useLibraryAccountController`、`library/core/account/providerAccountController.service`），登录窗口在 `components/login/`（`LoginHost` 挂在 `App.tsx`，各处经 `loginWindowStore.ts` 的 `openLoginWindow` 打开）。
- 恢复、主题和窗口：`useSessionRestoreController`、`useThemeController`、`useAppPreferences`、Electron bridge hooks。
- 导航/搜索/集合：`useAppNavigation.ts`、`useSearchNavigationStore.ts`、`useCollectionNavigationStore.ts`。
- 设置按领域拆分：`useThemeSettingsStore.ts`、`useTypographySettingsStore.ts`、`useLyricSettingsStore.ts`、`useVisualizerSettingsStore.ts`、`usePlayerChromeSettingsStore.ts`、`useHomeLayoutSettingsStore.ts`、`useAudioSettingsStore.ts`、`useDesktopSettingsStore.ts`、`useStageSettingsStore.ts`、`useSleepTimerStore.ts`、`useSettingsModalStore.ts`。
- 账户/quick editor：`useOnlineProviderAccountStore.ts`、`useThemeQuickEditorStore.ts`。

### Services

- 在线歌曲公共边界：`services/onlineMusic/omni.ts`；provider adapter/transport 只在实现层使用，详见 `services/onlineMusic/README.md`。
- 本地库：`localLibraryCatalogService.ts`、`localLibraryCatalogInternals.ts`、`localLibraryImportCatalog.ts`、`localMusicService.ts`、`localPlaylistService.ts`。
- 本地实体：`localLibraryEntityMutations.ts`、`localLibraryEntityRepository.ts`。
- Navidrome：`navidromeService.ts`；它是独立 Subsonic 服务，不是 Omni provider。
- 播放：`onlinePlayback.ts`、`playbackAdapters.ts`、`prefetchService.ts`；普通单路音源与恢复在 `components/app/playback/bridges/usePlaybackDeck.ts`，Web 音量链在 `services/playbackDeckGraph.ts`。
- 缓存/数据库：`db.ts`、`appDatabase.ts`、`repositories/*`、`coverCache.ts`、`audioCache.ts`、`binaryAssetStore.ts`。
- 主题：`themeCache.ts`、`themePreferences.ts`、`themeSanitizer.ts`。
- 同步：`services/sync/*`；编排从 `syncCoordinator.ts` 开始，配置快照在 `settingsSnapshot.ts`。

## Lyrics and visualizer

- 解析真源：`utils/lyrics/parserCore.ts`；后台解析：`workers/lyricsParser.worker.ts`、`metadataParser.worker.ts`。
- 行时序/短行：`utils/lyrics/renderHints.ts`。
- CJK semantic、sticky punctuation、display units：`utils/lyrics/cjkSemanticLayout.ts`。
- grapheme timing：`utils/lyrics/graphemeTiming.ts`。
- 共享字体、颜色、播放身份：`utils/fontStacks.ts`、`components/visualizer/colorMix.ts`、`utils/appPlaybackGuards.ts`。
- Visualizer 共享入口、契约和运行时：`components/visualizer/VisualizerRenderer.tsx`、`definition.ts`、`registry.tsx`、`tuningRegistry.ts`、`tuningDefinition.ts`、`runtime.ts`、`VisualizerShell.tsx`。
- 模式清单与具体入口：`components/visualizer/<mode>/entry.tsx`；`components/visualizer/` 下每个带 `entry.tsx` 的目录就是一个模式，清单以目录为准，这里不抄。
- 背景 registry：`components/visualizer/backgrounds/registry.tsx`；`backgrounds/` 下每个带 `entry.tsx` 的目录就是一个背景。
- 模式设置：优先看各模式目录的 `tuning.ts` / `*SettingsPanel.tsx`，再看 `VisPlaygroundSettingsPanel.tsx`。

详细模式边界、性能约定和共享 props 以 [`components/visualizer/README.md`](components/visualizer/README.md) 与 `definition.ts` 为准；不要在 README 复制完整接口。

## Settings, i18n and types

- 设置总入口：`components/modal/SettingsModal.tsx`；各类别在 `components/modal/settings/pages/<Name>Page.tsx`，以 `pages/index.ts` 的登记为准，帮助页是 `pages/HelpPage.tsx`；类别的分组和顺序在 `navigation/settingsNavModel.ts`，控件在 `kit/`，页面从窗口拿的东西在 `pages/settingsPageContext.ts`。电脑专用 Desktop 页已移除。
- 视觉配置 import/export：`components/modal/settings/pages/storage/visualConfigTransfer.ts` 的 `buildCurrentConfig`、`planConfigImport`、`applyImportedConfig`，画它的行在同目录的 `ConfigTransferRows.tsx`；编码在 `utils/appearanceCodec.ts` 的 `compressConfig`、`decompressConfig`。
- 命令注册：`components/command-palette/commandRegistry.ts`；上下文和命令类型在 `types.ts`。
- 本地化：`i18n/locales/en.ts`、`zh-CN.ts`、`in.ts`，配置在 `i18n/config.ts`。
- 共享产品类型：`types.ts`；音乐领域类型在 `types/appPlayback.ts`、`localLibrary.ts`、`navidrome.ts`、`onlineMusic.ts`。

## External and server boundaries

- Electron 基础宿主与音乐协议：`electron/main.cjs`、`preload.cjs`、`kugou/kugouApiBridge.cjs`；桌面更新、透明窗口重建与播放接管已移除。
- 外观导入导出仍复用 `services/obs/` 下必要的配置辅助；目录名不代表 OBS 外部功能仍保留。
- Web API handlers：`api/`（部署入口）与 `api-ts/`（TypeScript 源码）；主题/代理公共代码在 `shared/`。
- Sync Server：`sync-server/src/app.ts`（路由与协议）、`src/node.ts`、`src/cloudflare.ts`、`src/d1-emulator.ts`；Worker 包装在根 `worker/index.ts`。

## Where changes usually belong

1. 先用 `git ls-files` 验证路径，再用 `rg -n` 搜确切 symbol。
2. UI 结构改 `components`；app-level props/导航/展示派生改相邻 `components/app/*/build*.ts` 或 `create*.ts`。
3. 生命周期、副作用、用户动作编排改 `hooks`；跨组件状态改 `stores`。
4. 请求、缓存、解析、provider 和播放流程改 `services`；纯计算改 `utils`。
5. 在线歌曲先经过 `services/onlineMusic/omni.ts`；不要从组件直接调用 provider adapter。
6. visualizer 只消费解析后的 `LyricData` / `Line` / `Word`，不要把格式解析或 provider 逻辑塞进模式组件。
7. 新用户可见文案同步 `en.ts`、`zh-CN.ts`、`in.ts`；新增设置同时检查视觉导入导出和 command palette。
