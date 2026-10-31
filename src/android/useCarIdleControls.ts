import { useEffect } from 'react';
import { isAndroidCar } from './nativeBridge';

// 车机播放页的空闲显隐只影响当前界面，不修改桌面隐藏偏好。
/** 正在播放且没有其他操作层时启用；拖动期间不隐藏，触摸和重新进入前台会唤回。 */
export function useCarIdleControls(active: boolean, setHidden: (hidden: boolean) => void): void {
    useEffect(() => {
        if (!isAndroidCar()) return;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const clear = () => { if (timer !== undefined) clearTimeout(timer); timer = undefined; };
        const set = (hidden: boolean) => { setHidden(hidden); document.documentElement.dataset.carChromeHidden = String(hidden); };
        const reveal = () => {
            clear();
            set(false);
            if (active) timer = setTimeout(() => {
                // 下拉和输入仍在操作中时不隐藏；这不是持续轮询，只在空闲期限到达时确认一次。
                const popup = document.querySelector('[role="listbox"], [role="menu"], [role="dialog"]');
                const focused = document.activeElement as HTMLInputElement | null;
                if (popup || (focused?.tagName === 'INPUT' && !['range', 'checkbox', 'radio', 'button'].includes(focused.type)) || focused?.tagName === 'TEXTAREA') { reveal(); return; }
                set(true);
                console.info('[CarControls] 空闲隐藏播放操作栏');
            }, 5000);
        };
        const hold = () => { clear(); set(false); };
        const visible = () => { if (document.visibilityState === 'visible') reveal(); else clear(); };
        reveal();
        if (active) {
            window.addEventListener('pointerdown', hold, { passive: true });
            window.addEventListener('pointerup', reveal, { passive: true });
            window.addEventListener('pointercancel', reveal, { passive: true });
            window.addEventListener('wheel', reveal, { passive: true });
            window.addEventListener('keydown', reveal);
            document.addEventListener('visibilitychange', visible);
        }
        return () => {
            clear();
            window.removeEventListener('pointerdown', hold);
            window.removeEventListener('pointerup', reveal);
            window.removeEventListener('pointercancel', reveal);
            window.removeEventListener('wheel', reveal);
            window.removeEventListener('keydown', reveal);
            document.removeEventListener('visibilitychange', visible);
            delete document.documentElement.dataset.carChromeHidden;
        };
    }, [active, setHidden]);
}
