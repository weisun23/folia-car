import React from 'react';
import { Folder, Heart, PlayCircle, Search, Settings } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Theme } from '../types';

// 固定车机入口只调用已有页面动作，横屏侧栏与竖屏底栏共用这五个按钮。
export type CarNavigationAction = 'player' | 'favorites' | 'search' | 'local' | 'settings';
type CarNavigationProps = {
    active?: CarNavigationAction;
    theme?: Pick<Theme, 'backgroundColor' | 'primaryColor' | 'accentColor'>;
    onOpenPlayer: () => void;
    onOpenFavorites: () => void;
    onOpenSearch: () => void;
    onOpenLocal: () => void;
    onOpenSettings: () => void;
};

/** 车机常用入口保持固定位置，点击不会直接改变当前播放状态。 */
export default function CarNavigation({ active, theme, onOpenPlayer, onOpenFavorites, onOpenSearch, onOpenLocal, onOpenSettings }: CarNavigationProps) {
    const { t } = useTranslation();
    const items = [
        { id: 'player', icon: PlayCircle, label: 'car.navPlayer', onClick: onOpenPlayer },
        { id: 'favorites', icon: Heart, label: 'car.navFavorites', onClick: onOpenFavorites },
        { id: 'search', icon: Search, label: 'car.navSearch', onClick: onOpenSearch },
        { id: 'local', icon: Folder, label: 'car.navLocal', onClick: onOpenLocal },
        { id: 'settings', icon: Settings, label: 'car.navSettings', onClick: onOpenSettings },
    ];
    const style = theme ? { '--car-nav-bg': theme.backgroundColor, '--car-nav-text': theme.primaryColor, '--car-nav-accent': theme.accentColor } as React.CSSProperties : undefined;
    return (
        <nav data-car-navigation className="car-navigation" aria-label={t('car.navigation')} style={style}>
            {items.map(({ id, icon: Icon, label, onClick }) => (
                <button key={id} type="button" data-car-action={id} aria-label={t(label)} aria-current={active === id ? 'page' : undefined} onClick={() => {
                    console.info('[CarNavigation] 打开入口', { target: id });
                    onClick();
                }}>
                    <Icon size={26} aria-hidden="true" />
                    <span>{t(label)}</span>
                </button>
            ))}
        </nav>
    );
}
