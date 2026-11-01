import React from 'react';
import { useTranslation } from 'react-i18next';
import { DEFAULT_VISUALIZER_BACKGROUND_MODE, getVisualizerBackgroundRegistryEntry } from './registry';
import type { VisualizerBackgroundRenderProps } from './definition';
import VisualizerErrorBoundary from '../VisualizerErrorBoundary';
import { isAndroidBackgroundUnavailable } from '../../../android/visualizerSupport';

// src/components/visualizer/backgrounds/VisualizerBackgroundRenderer.tsx
// Selects the active shell background through the discoverable background registry.

const SelectedBackground: React.FC<VisualizerBackgroundRenderProps> = props => getVisualizerBackgroundRegistryEntry(props.config?.mode ?? DEFAULT_VISUALIZER_BACKGROUND_MODE).render(props);

const VisualizerBackgroundRenderer: React.FC<VisualizerBackgroundRenderProps> = (props) => {
    const { t } = useTranslation();
    if (props.config?.transparent || (props.config?.common?.opacity ?? 1) <= 0) {
        return null;
    }

    const mode = props.config?.mode ?? DEFAULT_VISUALIZER_BACKGROUND_MODE;
    if (isAndroidBackgroundUnavailable(mode)) return (
        <div className="absolute inset-0" style={{ backgroundColor: props.theme.backgroundColor }} data-car-background-unavailable={mode}>
            <div role="status" className="pointer-events-none absolute left-4 top-4 z-20 max-w-[65%] rounded-lg bg-black/85 p-3 text-white" style={{ fontSize: 28 }}>
                {t('car.backgroundUnsupported')}
            </div>
        </div>
    );
    const fallback = <div className="absolute inset-0" style={{ backgroundColor: props.theme.backgroundColor }} data-visualizer-background-fallback />;
    return (
        <VisualizerErrorBoundary key={mode} mode={`background:${mode}`} fallback={fallback}>
            <React.Suspense fallback={fallback}><SelectedBackground {...props} /></React.Suspense>
        </VisualizerErrorBoundary>
    );
};

export default VisualizerBackgroundRenderer;
