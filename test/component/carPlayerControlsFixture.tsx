import React from 'react';
import { createRoot } from 'react-dom/client';
import { motionValue } from 'framer-motion';
import '../../src/index.css';
import '../../src/android/car.css';
import CarPlayerControls from '../../src/components/floating-player/CarPlayerControls';
import { PlayerState } from '../../src/types';

// 只挂载真实车机底栏，排除gallery全部歌词/背景探针及外部资源对布局测量的干扰。
document.documentElement.dataset.foliaCar = 'true';
const root = document.getElementById('root')!;
root.dataset.probeSeeks = '0';
root.dataset.probeCommands = '';
createRoot(root).render(
    <div className="absolute top-0 right-0" style={{ left: 'var(--car-nav-width)', bottom: 'var(--car-nav-height)', background: '#171717', color: 'white', '--bg-color': '#171717' } as React.CSSProperties}>
        <div data-car-harness-content className="absolute inset-x-0" style={{ top: 120, bottom: 'var(--car-player-room)' }} />
        <div data-car-player-controls className="absolute bottom-4 left-1/2 w-full -translate-x-1/2 px-4">
            <CarPlayerControls title="这是一首需要省略的很长歌曲名称 · A very long song title" playerState={PlayerState.PLAYING} currentTime={motionValue(42)} duration={200}
                canTogglePlay controlsDisabled={false} primaryColor="#ffffff" secondaryColor="#cccccc" isDaylight={false}
                onTogglePlay={() => {}} onSeek={() => { root.dataset.probeSeeks = String(Number(root.dataset.probeSeeks) + 1); }} onNavigateToPlayer={() => {}}
                slotContext={{ loopMode: 'all', onToggleLoop: () => {}, canPrev: true, canNext: true, onPrev: () => {}, onNext: () => {}, onShuffle: () => {}, canShuffle: true,
                    onLike: () => {}, isLiked: false, likeDisabled: false, invokeCommandById: command => { root.dataset.probeCommands += `${command},`; }, canInvokeCommandById: () => true }} />
        </div>
    </div>,
);
