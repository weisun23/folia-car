import React from 'react';
import { defineVisualizerBackground } from '../definition';

const CoverBackground = React.lazy(() => import('./CoverBackground'));

/** 沿用内置背景注册契约，封面只在选中后加载。 */
export default defineVisualizerBackground({
    mode: 'cover', order: 15, labelKey: 'options.visualizerBackgroundModeCover', labelFallback: '当前歌曲封面',
    glyph: <><rect x="4" y="4" width="16" height="16" rx="2" /><path d="m4 16 5-5 4 4 3-3 4 4" /><circle cx="15" cy="8" r="1" /></>,
    song: ({ coverUrl }) => [coverUrl ?? null],
    render: props => <CoverBackground {...props} />,
});
