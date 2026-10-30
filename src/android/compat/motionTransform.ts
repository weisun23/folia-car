import type { MotionProps } from 'framer-motion';
import { isAndroidCar } from '../nativeBridge';

// 两个居中 Motion 节点在旧核需把位移合入 inline transform，否则会覆盖 CSS 的兼容变换。
export function androidCenteredTransform(translation: 'translateX(-50%)' | 'translate(-50%, -50%)'): MotionProps['transformTemplate'] {
    if (!isAndroidCar() || typeof CSS === 'undefined' || CSS.supports('translate', '0')) return undefined;
    return (_latest, generated) => generated && generated !== 'none' ? `${translation} ${generated}` : translation;
}
