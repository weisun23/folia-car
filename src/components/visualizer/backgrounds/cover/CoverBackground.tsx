import React, { useEffect } from 'react';
import type { VisualizerBackgroundRenderProps } from '../definition';
import { useFirstFrameDrawn } from '../../styleTransition/firstFrame';

/** 当前歌曲的清晰封面，仅使用静态图片和主题遮罩，不创建动画运行时。 */
const CoverBackground: React.FC<VisualizerBackgroundRenderProps> = ({ coverUrl, theme, config }) => {
    const drawn = useFirstFrameDrawn();
    useEffect(() => { if (!coverUrl) drawn(); }, [coverUrl, drawn]);

    return (
        <div className="absolute inset-0" style={{ backgroundColor: theme.backgroundColor }} data-visualizer-cover>
            {coverUrl && <img key={coverUrl} src={coverUrl} alt="" className="h-full w-full object-cover" decoding="async" onLoad={drawn} onError={event => { event.currentTarget.style.display = 'none'; drawn(); }} />}
            <div className="absolute inset-0" style={{ backgroundColor: theme.backgroundColor, opacity: 1 - (config?.common?.opacity ?? 0.75) }} />
        </div>
    );
};

export default CoverBackground;
