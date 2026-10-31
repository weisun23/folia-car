import React from 'react';
import { useRowAria } from './Row';
import { isAndroidCar } from '../../../../android/nativeBridge';

// src/components/modal/settings/kit/Toggle.tsx
// The on/off switch of a settings row. Named by the row it sits in, or by `labelledBy`. The thumb glides to its side
// and widens while the switch is pressed.

type ToggleProps = {
    checked: boolean;
    onChange: (checked: boolean) => void;
    disabled?: boolean;
    /** The id of what names it, where it sits outside a settings row. */
    labelledBy?: string;
};

export const Toggle: React.FC<ToggleProps> = ({ checked, onChange, disabled, labelledBy }) => {
    const native = isAndroidCar();
    const thumb = (
        <span
            data-toggle-knob
            className={`st-t-move absolute left-[3px] top-[3px] h-[18px] w-[18px] rounded-full shadow-[0_1px_2px_rgba(0,0,0,0.3)] ${native ? 'transition-[transform,background-color]' : 'transition-[translate,width,background-color] group-enabled:group-active:w-[22px]'} ${checked ? `bg-[var(--st-on-accent)] ${native ? '' : 'translate-x-4 group-enabled:group-active:translate-x-3'}` : 'bg-[var(--st-knob)]'}`}
            style={native ? { transform: `translateX(${checked ? 16 : 0}px)` } : undefined}
        />
    );
    return (
        <button
            type="button"
            role="switch"
            aria-checked={checked}
            {...useRowAria()}
            {...(labelledBy ? { 'aria-labelledby': labelledBy } : {})}
            disabled={disabled}
            onClick={() => onChange(!checked)}
            className={`st-toggle st-t-move group relative shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${native ? 'grid place-items-center' : `h-6 w-10 ${checked ? 'bg-[var(--st-accent)]' : 'bg-[var(--st-track)]'}`}`}
            style={native ? { width: 56, height: 48, minWidth: 48, minHeight: 48 } : undefined}
        >
            {native ? <span className="relative block h-6 w-10 rounded-full" style={{ backgroundColor: checked ? 'var(--st-accent)' : 'var(--st-track)' }}>{thumb}</span> : thumb}
        </button>
    );
};

export default Toggle;
