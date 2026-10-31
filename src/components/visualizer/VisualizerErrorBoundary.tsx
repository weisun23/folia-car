import React from 'react';

interface VisualizerErrorBoundaryProps {
    mode: string;
    fallback: React.ReactNode;
    children: React.ReactNode;
}

/** 隔离按需加载的歌词或背景错误，切换模式后由父级 key 创建新的边界。 */
export default class VisualizerErrorBoundary extends React.Component<VisualizerErrorBoundaryProps, { failed: boolean }> {
    state = { failed: false };

    static getDerivedStateFromError() { return { failed: true }; }

    componentDidCatch(error: Error, info: React.ErrorInfo) {
        console.error('[Visualizer] 模式 %s 渲染失败，使用轻量画面：', this.props.mode, error, info.componentStack);
    }

    render() { return this.state.failed ? this.props.fallback : this.props.children; }
}
