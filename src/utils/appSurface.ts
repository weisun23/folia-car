// 车机只挂载主应用，歌词预览仍沿用各组件自身的预览标记。
export const isMainAppSurface = typeof window !== 'undefined';
