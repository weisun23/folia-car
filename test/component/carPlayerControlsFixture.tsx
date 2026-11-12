import React, { useLayoutEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { motionValue } from 'framer-motion';
import '../../src/index.css';
import '../../src/android/car.css';
import FloatingPlayerControls from '../../src/components/FloatingPlayerControls';
import CarNavigation from '../../src/android/CarNavigation';
import { PlayerState } from '../../src/types';

// 只挂载真实车机底栏及导航；离散开关覆盖App的视图、歌曲与闲置状态，不加载曲库和歌词。
document.documentElement.dataset.foliaCar = 'true';
const root = document.getElementById('root')!;
for (const name of ['probeSeeks', 'probePlays', 'probePrev', 'probeNext', 'probeNavigate', 'probeNav']) root.dataset[name] = '0';
root.dataset.probeCommands = '';
const currentTime = motionValue(42);
const count = (name: string) => { root.dataset[name] = String(Number(root.dataset[name]) + 1); };

function CarPlayerFixture() {
    const [currentView, setCurrentView] = useState<'home' | 'player'>('home');
    const [hidden, setHidden] = useState(false);
    const [hasSong, setHasSong] = useState(true);
    useLayoutEffect(() => {
        // 与App现有的根布局同步保持一致，底栏自己同步最终显隐。
        document.documentElement.dataset.carPlayerLayout = currentView === 'player' ? 'detail' : 'compact';
        document.documentElement.dataset.carHasPlayer = String(hasSong);
    }, [currentView, hasSong]);
    return <>
        <CarNavigation active={currentView === 'player' ? 'player' : 'local'} onOpenPlayer={() => count('probeNav')}
            onOpenFavorites={() => count('probeNav')} onOpenSearch={() => count('probeNav')} onOpenLocal={() => count('probeNav')} onOpenSettings={() => count('probeNav')} />
        <div className="fixed inset-0" style={{ background: '#171717', color: 'white', '--bg-color': '#171717' } as React.CSSProperties}>
            <div className="absolute left-4 top-4 flex gap-2">
                <button data-car-harness-view onClick={() => setCurrentView(view => view === 'home' ? 'player' : 'home')}>view</button>
                <button data-car-harness-hidden onClick={() => setHidden(value => !value)}>hidden</button>
                <button data-car-harness-song onClick={() => setHasSong(value => !value)}>song</button>
            </div>
            <div data-car-harness-content className="absolute inset-x-0" style={{ top: 120, bottom: 'var(--car-player-room)' }} />
            {hasSong && <FloatingPlayerControls currentView={currentView} currentSong={{ name: '这是一首需要省略的很长歌曲名称 · A very long song title' }}
                playerState={PlayerState.PLAYING} currentTime={currentTime} duration={200} loopMode="all" audioSrc="fixture.mp3" lyrics={null}
                canTogglePlay controlsDisabled={false} primaryColor="#ffffff" secondaryColor="#cccccc" isDaylight={false} isHidden={hidden}
                onTogglePlay={() => count('probePlays')} onSeek={() => count('probeSeeks')} onNavigateToPlayer={() => { count('probeNavigate'); setCurrentView('player'); }}
                onToggleLoop={() => {}} onCommitBottomBarOffset={() => {}} slotPrimary="loop" slotSecondary="queue"
                trackNavigation={{ currentTrackKey: 'fixture', canPrev: true, canNext: true, onPrev: () => count('probePrev'), onNext: () => count('probeNext'), prevTitle: 'prev', nextTitle: 'next', prevLabel: 'prev', nextLabel: 'next' }}
                slotContext={{ onShuffle: () => {}, canShuffle: true, onLike: () => {}, isLiked: false, likeDisabled: false,
                    invokeCommandById: command => { root.dataset.probeCommands += `${command},`; }, canInvokeCommandById: () => true }} />}
        </div>
    </>;
}

createRoot(root).render(<CarPlayerFixture />);
