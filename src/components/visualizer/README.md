# Visualizer 代码地图

car.7 内建歌词仅保留 `classic` 与 `still`，背景仅保留 `backgrounds/common` 的静态主题配色和封面层。旧歌词模式回退到 Classic，旧背景回退到 Common；读取与导入不会删除已有主题或图片存储。

## 渲染入口

`VisualizerRenderer.tsx` 通过 `registry.tsx` 找到歌词模式，由 `VisualizerBackdrop.tsx` 统一挂载背景与模组舞台图层。保留的模式仍按 `entry.tsx` 自动发现，渲染器使用 `React.lazy`，普通模式切换与换歌背景过渡沿用 `styleTransition/`。

`classic/VisualizerClassic.tsx` 提供逐字歌词，`still/VisualizerStill.tsx` 提供静态歌词列表。两者继续使用统一歌词时钟、歌词解析结果和 `runtime.ts` 的行时序辅助。`GlowWord.tsx` 与相邻 `glowWord*` 文件保留 Classic 的逐字高亮。

`VisualizerHarmonyOverlay.tsx` 与 `harmonyRuntime.ts` 负责和声字幕；文字测量只依赖共享 `textMeasureCache.ts`，不依赖已移除的歌词样式。字幕字号由 `subtitleFontSizes.ts` 统一处理。

## 主题与设置

`useVisualizerBackgroundConfig.ts` 组合通用背景的封面取色开关与透明度。`backgrounds/common/FluidBackground.tsx` 保留静态封面柔焦与主题颜色渐变，不创建几何、节拍、Shader 或视频背景。

`classic/tuning.ts` 声明 Classic 参数、已发布存储键与设置动作。`tuningRegistry.ts` 发现参数声明，`window/useTuningDrafts.ts` 管理草稿与保存，`settingsPanels.tsx` 保留 Classic 设置。`window/VisPlayground.tsx` 提供歌词与背景预览、字体和字幕设置。

AI 配色、保存主题、预置主题、封面取色和导入导出继续使用原主题流程。外观配置运输在 `services/obs/visualSettingsConfig.ts`、`utils/appearanceCodec.ts` 和 `components/modal/settings/pages/storage/visualConfigTransfer.ts`；旧重效果字段可被识别和忽略，保留字段继续往返。

## 注册与模组

内建 id 的权威清单位于 `types/visualizerModes.ts`，两个 registry 启动时断言它与 `entry.tsx` 目录一致。模组模式和背景使用 `mod:` 前缀，继续通过 Folium registry 接入；模组系统未在本轮删除。

相关回归位于 `test/unit/visualizer/`，其中 `car7Lightweight.test.ts` 覆盖模式清单、旧启动配置、JSON 与短码主题回退，其他测试继续覆盖 Classic 参数、预览、字幕、和声和过渡。
