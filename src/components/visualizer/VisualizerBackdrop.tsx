import React, { createContext, useMemo, useState } from 'react';
import type { MotionValue } from 'framer-motion';
import type { AudioBands, Theme } from '../../types';
import type { VisualizerRegistryEntry, VisualizerSharedProps } from './definition';
import VisualizerBackgroundRenderer from './backgrounds/VisualizerBackgroundRenderer';
import VisualizerBackgroundTransition from './styleTransition/VisualizerBackgroundTransition';
import type { LayerTransition } from './styleTransition/layerTransition';
import { getSizedCoverUrl } from '../../utils/coverUrl';

// src/components/visualizer/VisualizerBackdrop.tsx
// 歌词样式共用的背景与透明度外壳，切换样式时保留背景实例和原有转场。

/** 背景外壳的指针区域供当前样式监听原生返回与面板交互。 */
export interface VisualizerBackdropFrame {
    pointerArea: HTMLElement | null;
}

export const VisualizerBackdropContext = createContext<VisualizerBackdropFrame | null>(null);

export type VisualizerBackdropSharedProps = Pick<
    VisualizerSharedProps,
    | 'coverUrl'
    | 'isDaylight'
    | 'seed'
    | 'background'
    | 'staticMode'
    | 'backgroundStaticMode'
    | 'paused'
    | 'isPreviewMode'
>;

interface VisualizerBackdropLayersProps {
    theme: Theme;
    audioPower: MotionValue<number>;
    audioBands: AudioBands;
    sharedProps?: VisualizerBackdropSharedProps;
    renderBackground: boolean;
    /** The transition a background change plays; left out or null, the new background shows at once. */
    transition?: LayerTransition | null;
    /** A background change made now waits to start, with the style switch it is made with. */
    waits?: boolean;
}

/** The layers under a style's lyrics, bottom first. */
export const VisualizerBackdropLayers: React.FC<VisualizerBackdropLayersProps> = ({
    theme,
    audioPower,
    audioBands,
    sharedProps,
    renderBackground,
    transition = null,
    waits = false,
}) => {
    const staticMode = sharedProps?.staticMode ?? false;
    const paused = sharedProps?.paused ?? false;
    // 关闭背景立即卸载转场和离场副本，避免透明的 Shader/动画继续占用车机资源。
    const backgroundEnabled = renderBackground && !sharedProps?.background?.transparent && (sharedProps?.background?.common?.opacity ?? 1) > 0;

    return (
        <>
            {backgroundEnabled && <VisualizerBackgroundTransition
                inputs={{
                    config: sharedProps?.background,
                    theme,
                    isDaylight: sharedProps?.isDaylight ?? false,
                    coverUrl: getSizedCoverUrl(sharedProps?.coverUrl, 1024) || undefined,
                    audioPower,
                    audioBands,
                    seed: sharedProps?.seed,
                    staticMode: staticMode || (sharedProps?.backgroundStaticMode ?? false),
                    paused,
                    blendMs: transition ? (transition.enter.delay ?? 0) + transition.enter.duration : 0,
                }}
                drawn={renderBackground}
                transition={transition}
                waits={waits}
                render={inputs => <VisualizerBackgroundRenderer {...inputs} />}
            />}

        </>
    );
};

interface VisualizerBackdropProps {
    /** The style on screen: it says which background it is drawn over. */
    entry: VisualizerRegistryEntry;
    props: VisualizerSharedProps;
    /** The transition a background change plays, the style switch's; left out or null to cut. */
    transition?: LayerTransition | null;
    /** The style switch waits for the new style's first frame: a background change made now waits with it. */
    waits?: boolean;
    children: React.ReactNode;
}

/**
 * The style on screen over its layers and between the stage layers, all at the visualizer's opacity.
 * The box is the one the style's shell had (full size, clipped), so the layers sit and paint where they
 * did inside it.
 */
const VisualizerBackdrop: React.FC<VisualizerBackdropProps> = ({ entry, props, transition, waits, children }) => {
    const [pointerArea, setPointerArea] = useState<HTMLDivElement | null>(null);
    const frame = useMemo<VisualizerBackdropFrame>(() => ({ pointerArea }), [pointerArea]);

    return (
        <div ref={setPointerArea} className="relative w-full h-full overflow-hidden" style={{ opacity: props.visualizerOpacity ?? 1 }}>
            <VisualizerBackdropLayers
                theme={props.theme}
                audioPower={props.audioPower}
                audioBands={props.audioBands}
                sharedProps={entry.background ? { ...props, background: entry.background(props) } : props}
                renderBackground={entry.background !== false}
                transition={transition}
                waits={waits}
            />
            <VisualizerBackdropContext.Provider value={frame}>
                {children}
            </VisualizerBackdropContext.Provider>
        </div>
    );
};

export default VisualizerBackdrop;
