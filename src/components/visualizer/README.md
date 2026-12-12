# Visualizer 代码地图

车机提供 18 种官方歌词、6 种官方背景及当前歌曲封面背景，默认继续使用 `classic`、静态 `common` 背景和 30 FPS。高开销的「隐喻」按需加载，默认使用 0.75 倍分辨率。历史保存的官方模式可以继续选择；未知模式回退到 Classic／Common，读取与导入不会删除已有主题或图片存储。

## 渲染入口

每种样式在自己的`entry.tsx`登记`performanceTier: 'light' | 'balanced' | 'heavy'`，描述当前默认效果的源码开销估计。`definition.ts`声明固定档位，随机候选按该元数据分组，手选保留原顺序并标注档位；没有新增持久化配置或运行时探针。背景、帧率、用户调高特效及GPU兼容性不由此标签推断。完整依据见[car.30记录](../../../docs/car/car30-style-cost-2026-11-12.md)。

`VisualizerRenderer.tsx` 通过 `registry.tsx` 找到歌词模式，由 `VisualizerBackdrop.tsx` 统一挂载背景。模式仍按 `entry.tsx` 自动发现，元数据同步注册，渲染器与参数面板使用 `React.lazy` 按需加载，普通模式切换与换歌背景过渡沿用 `styleTransition/`。未选中的 Shader、Pixi 和 Three.js 效果不会初始化运行时。

`classic/Visualizer.tsx` 提供逐字歌词，`still/VisualizerStill.tsx` 提供静态歌词列表。其余样式各自保留官方原目录和参数声明，继续使用统一歌词时钟、歌词解析结果和 `runtime.ts` 的行时序辅助。`GlowWord.tsx` 与相邻 `glowWord*` 文件保留 Classic 的逐字高亮。

`VisualizerHarmonyOverlay.tsx` 与 `harmonyRuntime.ts` 负责和声字幕；文字测量只依赖共享 `textMeasureCache.ts`，不依赖已移除的歌词样式。字幕字号由 `subtitleFontSizes.ts` 统一处理。

## 主题与设置

`useVisualizerBackgroundConfig.ts` 组合背景配置。内置背景为 Common、清晰封面、Monet、Nomand、Latent、URL 和 Sora，只有选中的背景挂载渲染。静态模式保留封面柔焦与主题颜色，Common 的几何层仅在用户打开动态背景时加载。

各模式的 `tuning.ts` 声明参数、已发布存储键与设置动作。`tuningRegistry.ts` 发现参数声明，`window/useTuningDrafts.ts` 管理草稿与保存，`settingsPanels.tsx` 和模式自己的面板保留官方设置。`window/VisPlayground.tsx` 提供歌词与背景预览、字体和字幕设置。上传头像、肖像和背景沿用原 IndexedDB 服务与对象 URL 生命周期。

AI 配色、保存主题、预置主题、封面取色和导入导出继续使用原主题流程。外观配置运输在 `services/obs/visualSettingsConfig.ts`、`utils/appearanceCodec.ts` 和 `components/modal/settings/pages/storage/visualConfigTransfer.ts`；官方歌词与背景参数按原短码契约运输，保留配色、字幕和通用开关。

## 注册与模组

内建 id 的权威清单位于 `types/visualizerModes.ts`，两个 registry 启动时断言它与 `entry.tsx` 目录一致。车机仍不提供模组执行层、扩展注册、智能节拍分析或混音模型，样式中的对应挂钩已裁除；普通歌词时序与音频频段动效继续使用现有播放器信号。

相关回归位于 `test/unit/visualizer/`，其中 `car7Lightweight.test.ts` 和 `officialStylesRestore.test.ts` 覆盖历史配置、完整模式清单、轻量默认值及短码兼容，其他测试继续覆盖参数、预览、字幕、和声和过渡。
