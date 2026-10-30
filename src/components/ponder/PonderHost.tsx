import React, { Suspense, lazy } from 'react';
import { AnimatePresence } from 'framer-motion';
import { countRender } from '../../dev/renderCount';
import { usePonderStore } from '../../stores/usePonderStore';
import PagePonderTouchButton from './PagePonderTouchButton';
import PonderNavigationPage from './PonderNavigationPage';
import type { Theme } from '../../types';

// src/components/ponder/PonderHost.tsx
// 思索功能的触摸入口与按需懒加载的教程层。
//
// 教程层单独走 React.lazy，理由和 App.tsx:22 对 AutomixTransitionAnimation 的处理一样：
// animejs 约 38KB gz，只有真的要看教程时才该下载它。

const PonderStage = lazy(() => import('./PonderStage'));

type PonderHostProps = {
    theme?: Theme;
    isDaylight: boolean;
};

const PonderHost: React.FC<PonderHostProps> = ({ theme, isDaylight }) => {
    // 光标跟随必须一次重渲染都不产生，这个计数是那条约束唯一可验证的出口。
    countRender('PonderHost');
    const hasSession = usePonderStore(state => state.session !== null);

    return (
        <>
            <PonderNavigationPage theme={theme} isDaylight={isDaylight} />

            <PagePonderTouchButton theme={theme} isDaylight={isDaylight} />

            {/* 教程层自己带进出场，AnimatePresence 负责在 session 清掉之后留住它把退场播完。 */}
            <AnimatePresence>
                {hasSession && (
                    <Suspense key="ponder-stage" fallback={null}>
                        <PonderStage theme={theme} isDaylight={isDaylight} />
                    </Suspense>
                )}
            </AnimatePresence>
        </>
    );
};

export default PonderHost;
