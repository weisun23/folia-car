import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { motionValue } from 'framer-motion';
import VisualizerRenderer from '../../src/components/visualizer/VisualizerRenderer';
import { StyleFrameContext } from '../../src/components/visualizer/styleTransition/VisualizerStyleTransition';
import { DEFAULT_THEME } from '../../src/services/baseThemes';
import { parseLRC, parseQRC } from '../../src/utils/lyrics/parserCore';
import { getLineRenderEndTime } from '../../src/utils/lyrics/renderHints';
import { isBuiltinVisualizerMode } from '../../src/types/visualizerModes';
import type { AudioBands, VisualizerMode } from '../../src/types';
import type { ProbeDefinition } from './definition';

// 十七种歌词样式的隔离探针；只使用原创合成歌词，不加载账户、音频或在线歌曲。
const SAMPLE_LINES = ['晨光点亮安静小路', '纸船慢慢经过石桥', '窗边风铃轻轻摇响', '远处云朵变成小岛', '沿着河流继续前行'];
const LONG_LINE = '晨光沿着弯弯的小路经过安静的石桥，纸船载着彩色的梦慢慢漂向远方，窗边的风铃唱起轻柔的旋律，我们把每一片云朵都想象成天空中的小岛。';

interface ProbeSnapshot {
    mode: VisualizerMode;
    input: string;
    time: number;
    paused: boolean;
    showText: boolean;
    activeLineIndex: number;
    activeText: string;
    wordByWord: boolean;
    scale: number;
    android: boolean;
    stage: { width: number; height: number };
    contexts: Array<{ kind: string; lost: boolean; width: number; height: number }>;
    contextLost: number;
    errors: string[];
    fallbacks: string[];
    textBounds: Array<{ text: string; x: number; y: number; width: number; height: number; outside: boolean }>;
}

declare global {
    interface Window {
        __carLyricStylesProbe?: { snapshot: () => ProbeSnapshot; seek: (time: number) => void; pause: () => void; showText: (shown: boolean) => void };
    }
}

const CarLyricStylesProbe = () => {
    const settings = useMemo(() => {
        const query = new URLSearchParams(window.location.search);
        const mode = query.get('mode');
        const selectedMode: VisualizerMode = isBuiltinVisualizerMode(mode) ? mode : 'classic';
        const scale = Number(query.get('scale') ?? 1);
        const time = Number(query.get('time') ?? 3);
        return { mode: selectedMode, input: query.get('input') ?? 'lrc',
            scale: Number.isFinite(scale) ? Math.max(0.5, Math.min(scale, 2)) : 1,
            time: Number.isFinite(time) ? Math.max(0, Math.min(time, 39)) : 3,
            playing: query.get('playing') === '1', android: query.get('android') !== '0', ai: query.get('ai') === '1', opaque: query.get('opaque') === '1' };
    }, []);
    const lyrics = useMemo(() => {
        if (settings.input === 'qrc') {
            return parseQRC(SAMPLE_LINES.map((text, index) => {
                const start = index * 8000;
                return `[${start},8000]${Array.from(text).map((glyph, offset) => `${glyph}(${start + offset * 1000},1000)`).join('')}`;
            }).join('\n'));
        }
        return parseLRC(SAMPLE_LINES.map((text, index) => `[00:${String(index * 8).padStart(2, '0')}.00]${settings.input === 'long' ? LONG_LINE : text}`).join('\n'));
    }, [settings.input]);
    const theme = useMemo(() => settings.ai ? { ...DEFAULT_THEME, name: '探针模拟AI配色', backgroundColor: '#101825', primaryColor: '#d9fff3',
        accentColor: '#56e3c1', secondaryColor: '#a8b1d5', wordColors: [{ word: '晨光', color: '#ffd18a' }, { word: '纸船', color: '#9ab6ff' }] } : DEFAULT_THEME, [settings.ai]);
    const currentTime = useMemo(() => motionValue(settings.time), [settings.time]);
    const audioPower = useMemo(() => motionValue(0), []);
    const audioBands = useMemo<AudioBands>(() => ({ bass: motionValue(0), lowMid: motionValue(0), mid: motionValue(0), vocal: motionValue(0), treble: motionValue(0), spectrum: motionValue(new Uint8Array(64)) }), []);
    const findLine = useCallback((time: number) => lyrics.lines.findIndex(line => time >= line.startTime && time < getLineRenderEndTime(line)), [lyrics]);
    const [currentLineIndex, setCurrentLineIndex] = useState(() => findLine(settings.time));
    const currentLineIndexRef = useRef(currentLineIndex);
    const [paused, setPaused] = useState(!settings.playing);
    const [showText, setShowText] = useState(true);
    const [ready, setReady] = useState(false);
    const stageRef = useRef<HTMLDivElement>(null);
    const clockRef = useRef<HTMLSpanElement>(null);
    const contextsRef = useRef(new WeakMap<HTMLCanvasElement, { kind: string; lost: () => boolean }>());
    const errorsRef = useRef<string[]>([]);
    const lostRef = useRef(0);

    useEffect(() => {
        const originalNative = Capacitor.isNativePlatform;
        const originalPlatform = Capacitor.getPlatform;
        const originalCar = document.documentElement.dataset.foliaCar;
        const originalGetContext = HTMLCanvasElement.prototype.getContext;
        // 在真实 getContext 返回后仅登记已有上下文，不主动创建探测画布，也不更改渲染参数。
        HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...args: unknown[]) {
            const context = Reflect.apply(originalGetContext, this, [kind, ...args]);
            if (context) contextsRef.current.set(this, { kind, lost: () => typeof context.isContextLost === 'function' && context.isContextLost() });
            return context;
        };
        if (settings.android) {
            Capacitor.isNativePlatform = () => true;
            Capacitor.getPlatform = () => 'android';
            document.documentElement.dataset.foliaCar = 'true';
        }
        const onError = (event: ErrorEvent) => errorsRef.current.push(event.message);
        const onRejection = (event: PromiseRejectionEvent) => errorsRef.current.push(String(event.reason));
        const onContextLost = () => { lostRef.current += 1; };
        window.addEventListener('error', onError);
        window.addEventListener('unhandledrejection', onRejection);
        document.addEventListener('webglcontextlost', onContextLost, true);
        setReady(true);
        return () => {
            Capacitor.isNativePlatform = originalNative;
            Capacitor.getPlatform = originalPlatform;
            HTMLCanvasElement.prototype.getContext = originalGetContext;
            if (originalCar === undefined) delete document.documentElement.dataset.foliaCar;
            else document.documentElement.dataset.foliaCar = originalCar;
            window.removeEventListener('error', onError);
            window.removeEventListener('unhandledrejection', onRejection);
            document.removeEventListener('webglcontextlost', onContextLost, true);
        };
    }, [settings.android]);

    const seek = useCallback((time: number) => {
        const next = Math.max(0, Math.min(time, 39.99));
        currentTime.set(next);
        const nextIndex = findLine(next);
        if (currentLineIndexRef.current !== nextIndex) {
            currentLineIndexRef.current = nextIndex;
            setCurrentLineIndex(nextIndex);
        }
        if (clockRef.current) clockRef.current.textContent = `${next.toFixed(3)}s`;
    }, [currentTime, findLine]);
    useEffect(() => {
        if (!ready || paused) return;
        let frame = 0;
        let previous = performance.now();
        const tick = (now: number) => {
            const next = (currentTime.get() + Math.min((now - previous) / 1000, 0.25)) % 40;
            previous = now;
            seek(next);
            frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
    }, [currentTime, paused, ready, seek]);

    useEffect(() => {
        const control = {
            seek, pause: () => setPaused(true), showText: setShowText,
            snapshot: (): ProbeSnapshot => {
                const stage = stageRef.current!;
                const box = stage.getBoundingClientRect();
                const textBounds: ProbeSnapshot['textBounds'] = [];
                const walker = document.createTreeWalker(stage, NodeFilter.SHOW_TEXT);
                while (walker.nextNode()) {
                    const text = walker.currentNode;
                    const parent = text.parentElement;
                    if (!parent || !text.textContent?.trim()) continue;
                    // 忽略被父级转场隐藏的旧行，避免把透明预热文字误报成越界歌词。
                    let visible = true;
                    for (let ancestor: HTMLElement | null = parent; ancestor && ancestor !== stage.parentElement; ancestor = ancestor.parentElement) {
                        const style = getComputedStyle(ancestor);
                        if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) < 0.05) { visible = false; break; }
                    }
                    if (!visible) continue;
                    const range = document.createRange();
                    range.selectNodeContents(text);
                    const rect = range.getBoundingClientRect();
                    if (rect.width < 1 || rect.height < 1) continue;
                    textBounds.push({ text: text.textContent, x: rect.x - box.x, y: rect.y - box.y, width: rect.width, height: rect.height,
                        outside: rect.left < box.left - 1 || rect.right > box.right + 1 || rect.top < box.top - 1 || rect.bottom > box.bottom + 1 });
                }
                return { mode: settings.mode, input: settings.input, time: currentTime.get(), paused, showText, activeLineIndex: currentLineIndex,
                    activeText: lyrics.lines[currentLineIndex]?.fullText ?? '', wordByWord: lyrics.isWordByWord ?? false, scale: settings.scale,
                    android: settings.android, stage: { width: box.width, height: box.height }, contextLost: lostRef.current, errors: [...errorsRef.current], textBounds,
                    contexts: Array.from(stage.querySelectorAll('canvas')).flatMap(canvas => { const context = contextsRef.current.get(canvas);
                        return context ? [{ kind: context.kind, lost: context.lost(), width: canvas.width, height: canvas.height }] : []; }),
                    fallbacks: Array.from(stage.querySelectorAll('[data-car-visualizer-unavailable], [data-visualizer-style-fallback]')).map(element => element.getAttribute('data-car-visualizer-unavailable') ?? 'text-fallback') };
            },
        };
        window.__carLyricStylesProbe = control;
        return () => { if (window.__carLyricStylesProbe === control) delete window.__carLyricStylesProbe; };
    }, [currentLineIndex, currentTime, lyrics, paused, seek, settings, showText]);
    const frameStyle = useCallback((mode: VisualizerMode, content: React.ReactNode) => <div data-probe-rendered-mode={mode} style={{ position: 'absolute', inset: 0 }}>{content}</div>, []);

    return <div data-car-lyric-probe data-ready={ready} data-mode={settings.mode} style={{ position: 'fixed', inset: 0, display: 'flex', flexDirection: 'column', background: theme.backgroundColor, color: theme.primaryColor }}>
        <div style={{ height: 48, flexShrink: 0, display: 'flex', alignItems: 'center', gap: 12, padding: '0 12px', font: '13px sans-serif' }}>
            <span>{settings.mode} · {settings.input} · {settings.scale}× · {settings.android ? 'Android' : 'Web'}</span>
            <button type="button" data-car-lyric-pause onClick={() => setPaused(value => !value)}>{paused ? '播放' : '暂停'}</button>
            <button type="button" onClick={() => seek(3)}>定位3秒</button>
            <button type="button" data-car-lyric-show-text onClick={() => setShowText(value => !value)}>{showText ? '隐藏歌词' : '显示歌词'}</button>
            <span ref={clockRef}>{settings.time.toFixed(3)}s</span>
        </div>
        <div ref={stageRef} data-car-lyric-stage style={{ position: 'relative', flex: '1 1 auto', minHeight: 0, overflow: 'hidden', background: theme.backgroundColor }}>
            {ready && <StyleFrameContext.Provider value={frameStyle}>
                <VisualizerRenderer mode={settings.mode} currentTime={currentTime} currentLineIndex={currentLineIndex} lines={lyrics.lines} theme={theme}
                    audioPower={audioPower} audioBands={audioBands} seed="car-lyric-synthetic" duration={40} showText={showText} paused={paused}
                    staticMode={false} isPlayerChromeHidden hideTranslationSubtitle showSubtitleTranslation={false} showHarmonySubtitle={false}
                    lyricsFontScale={settings.scale} subtitleFontScale={settings.scale} background={{ mode: 'common', transparent: !settings.opaque }} />
            </StyleFrameContext.Provider>}
        </div>
    </div>;
};

export default { id: 'carLyricStyles', title: '车机十七种歌词实绘', description: '原创LRC/QRC、暂停3秒/播放、长句、字号和模拟AI配色；可用opaque=1检查样式自带场景。', Component: CarLyricStylesProbe } satisfies ProbeDefinition;
