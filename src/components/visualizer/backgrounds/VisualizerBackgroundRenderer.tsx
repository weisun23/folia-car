import React from 'react';
import { DEFAULT_VISUALIZER_BACKGROUND_MODE, getVisualizerBackgroundRegistryEntry } from './registry';
import type { VisualizerBackgroundRenderProps } from './definition';
import VisualizerErrorBoundary from '../VisualizerErrorBoundary';

// src/components/visualizer/backgrounds/VisualizerBackgroundRenderer.tsx
// Selects the active shell background through the discoverable background registry.

const SelectedBackground: React.FC<VisualizerBackgroundRenderProps> = props => getVisualizerBackgroundRegistryEntry(props.config?.mode ?? DEFAULT_VISUALIZER_BACKGROUND_MODE).render(props);

const VisualizerBackgroundRenderer: React.FC<VisualizerBackgroundRenderProps> = (props) => {
    if (props.config?.transparent || (props.config?.common?.opacity ?? 1) <= 0) {
        return null;
    }

    const mode = props.config?.mode ?? DEFAULT_VISUALIZER_BACKGROUND_MODE;
    const fallback = <div className="absolute inset-0" style={{ backgroundColor: props.theme.backgroundColor }} data-visualizer-background-fallback />;
    return (
        <VisualizerErrorBoundary key={mode} mode={`background:${mode}`} fallback={fallback}>
            <React.Suspense fallback={fallback}><SelectedBackground {...props} /></React.Suspense>
        </VisualizerErrorBoundary>
    );
};

export default VisualizerBackgroundRenderer;
