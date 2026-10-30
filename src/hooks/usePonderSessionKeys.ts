import { useEffect } from 'react';
import { usePonderStore } from '../stores/usePonderStore';

// 教程作为弹窗保留通用Escape关闭，播放控制由触摸控件处理。
export const usePonderSessionKeys = ({ isActive }: { isActive: boolean }) => {
    useEffect(() => {
        if (!isActive) return;
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || event.isComposing) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            usePonderStore.getState().closePonder();
        };
        window.addEventListener('keydown', handleKeyDown, { capture: true });
        return () => window.removeEventListener('keydown', handleKeyDown, { capture: true });
    }, [isActive]);
};

export default usePonderSessionKeys;
