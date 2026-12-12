import React, { useEffect, useState } from 'react';
import { motion, MotionValue, Variants, useMotionValueEvent } from 'framer-motion';
import { Theme, Word as WordType } from '../../../types';
import { GlowWord } from '../GlowWord';
import { getGlowWordActiveEndTime, type GlowWordRenderProfile } from '../glowWordTiming';
import { PARTITA_WORD_LAYOUT_STYLE, type WordLayoutConfig, getActiveColor } from './partitaLayout';
import { isAndroidCar } from '../../../android/nativeBridge';

// src/components/visualizer/partita/PartitaChunk.tsx
// 一列中的一个 chunk：组合 GlowWord 与引导线，chunk 自身只订阅粗粒度状态。

// Word component is still basically Classic under the hood.
// The big difference is that here the word lives inside a chunked column layout instead of a free-form line.
// Chunk is the structural wrapper.
// It does not own lyric timing directly; it mostly exists so guide lines and grouped word offsets have a place to live.
export const PartitaChunk: React.FC<{
    chunkWords: WordType[];
    displayWords: WordType[];
    config: WordLayoutConfig;
    guideIndex: number;
    currentTime: MotionValue<number>;
    theme: Theme;
    layoutVariants: Variants;
    bodyVariants: Variants;
    baseColor: string;
    renderProfile: GlowWordRenderProfile;
    isChorus?: boolean;
    showGuideLines: boolean;
    /** 车机上的多词歌词需要同时给相邻词和相邻行留出空间。 */
    fitWords?: boolean;
    fontSize: string;
}> = ({ chunkWords, displayWords, config, guideIndex, currentTime, theme, layoutVariants, bodyVariants, baseColor, renderProfile, isChorus, showGuideLines, fitWords, fontSize }) => {
    const chunkStartTime = chunkWords[0].startTime;
    const chunkEndTime = getGlowWordActiveEndTime(chunkWords[chunkWords.length - 1], renderProfile);
    const getStatus = (latest: number): 'waiting' | 'active' | 'passed' => {
        if (latest >= chunkStartTime - renderProfile.wordLookahead && latest <= chunkEndTime) {
            return 'active';
        }
        return latest > chunkEndTime ? 'passed' : 'waiting';
    };
    // 车机切换样式或暂停挂载时可能没有下一帧时钟事件，首帧须直接显示已进入的 chunk。
    const [chunkStatus, setChunkStatus] = useState(() => isAndroidCar() ? getStatus(currentTime.get()) : 'waiting');
    useEffect(() => {
        if (isAndroidCar()) setChunkStatus(current => { const next = getStatus(currentTime.get()); return current === next ? current : next; });
    }, [currentTime, chunkStartTime, chunkEndTime, renderProfile.wordLookahead]);
    useMotionValueEvent(currentTime, 'change', (latest: number) => {
        const next = getStatus(latest);
        if (next !== chunkStatus) setChunkStatus(next);
    });

    const activeColor = getActiveColor(displayWords.map(w => w.text).join(' '), theme);
    const guidePosition = guideIndex % 2 === 0 ? 'left' : 'right';
    // GlowWord 高亮时再乘 1.4，transform 不参与排版。将峰值收进原词框，保留已唱与高亮的尺寸对比。
    const wordScale = fitWords ? Math.min(1, config.scale) / 1.4 : config.scale;
    const intensity = theme.animationIntensity;
    const isCalm = intensity === 'calm';
    const isChaotic = intensity === 'chaotic';
    // 两个相邻字可能同时向中间偏移，0.8rem 的间距还需要容纳旋转后的边角。
    const baseSpread = isCalm ? 0 : fitWords ? 4 : isChaotic ? 15 : 6;
    const baseRotate = isCalm ? 0 : fitWords ? 2 : isChaotic ? 8 : 3;

    return (
        <motion.div
            className="inline-flex origin-center relative whitespace-nowrap items-center justify-center flex-row"
            style={{
                marginBottom: config.marginBottom,
                alignSelf: config.alignSelf,
                lineHeight: 1,
                minWidth: 'auto',
                minHeight: 'auto',
                padding: '0.2rem 0.5rem',
            }}
            animate={{
                opacity: chunkStatus === 'waiting' ? 0 : 1,
                scale: chunkStatus === 'waiting' ? 0.85 : 1,
                x: chunkStatus === 'waiting'
                    ? config.x + (guidePosition === 'left' ? -40 : 40)
                    : config.x,
                y: config.y,
                rotate: config.rotate,
            }}
            transition={chunkStatus === 'active' ? {
                type: 'spring' as const,
                stiffness: 200,
                damping: 20,
                opacity: { duration: 0.1 },
            } : {
                duration: 0.4,
                ease: 'easeOut' as const,
            }}
        >
            {showGuideLines && guidePosition === 'left' && (
                <>
                    <motion.span
                        className="absolute w-px pointer-events-none"
                        style={{
                            left: '-8px',
                            bottom: '-16px',
                            height: '32px',
                            transformOrigin: 'bottom',
                            backgroundColor: chunkStatus === 'active' ? activeColor : chunkStatus === 'passed' ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.14)',
                            boxShadow: chunkStatus === 'active' ? `0 0 10px ${activeColor}45` : 'none',
                        }}
                        animate={{
                            scaleY: chunkStatus === 'waiting' ? 0 : 1,
                            opacity: chunkStatus === 'waiting' ? 0 : 1,
                        }}
                        transition={{
                            duration: 0.4,
                            ease: 'easeOut' as const,
                        }}
                        aria-hidden="true"
                    />
                    <motion.span
                        className="absolute h-px pointer-events-none"
                        style={{
                            left: '-16px',
                            bottom: '-8px',
                            width: 'calc(100% + 36px)',
                            transformOrigin: 'left',
                            backgroundColor: chunkStatus === 'active' ? activeColor : chunkStatus === 'passed' ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.14)',
                            boxShadow: chunkStatus === 'active' ? `0 0 10px ${activeColor}35` : 'none',
                        }}
                        animate={{
                            scaleX: chunkStatus === 'waiting' ? 0 : 1,
                            opacity: chunkStatus === 'waiting' ? 0 : 1,
                        }}
                        transition={{
                            duration: 0.4,
                            ease: 'easeOut' as const,
                        }}
                        aria-hidden="true"
                    />
                </>
            )}
            {showGuideLines && guidePosition === 'right' && (
                <>
                    <motion.span
                        className="absolute w-px pointer-events-none"
                        style={{
                            right: '-8px',
                            bottom: '-16px',
                            height: '32px',
                            transformOrigin: 'bottom',
                            backgroundColor: chunkStatus === 'active' ? activeColor : chunkStatus === 'passed' ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.14)',
                            boxShadow: chunkStatus === 'active' ? `0 0 10px ${activeColor}45` : 'none',
                        }}
                        animate={{
                            scaleY: chunkStatus === 'waiting' ? 0 : 1,
                            opacity: chunkStatus === 'waiting' ? 0 : 1,
                        }}
                        transition={{
                            duration: 0.4,
                            ease: 'easeOut' as const,
                        }}
                        aria-hidden="true"
                    />
                    <motion.span
                        className="absolute h-px pointer-events-none"
                        style={{
                            right: '-16px',
                            bottom: '-8px',
                            width: 'calc(100% + 36px)',
                            transformOrigin: 'right',
                            backgroundColor: chunkStatus === 'active' ? activeColor : chunkStatus === 'passed' ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.14)',
                            boxShadow: chunkStatus === 'active' ? `0 0 10px ${activeColor}35` : 'none',
                        }}
                        animate={{
                            scaleX: chunkStatus === 'waiting' ? 0 : 1,
                            opacity: chunkStatus === 'waiting' ? 0 : 1,
                        }}
                        transition={{
                            duration: 0.4,
                            ease: 'easeOut' as const,
                        }}
                        aria-hidden="true"
                    />
                </>
            )}

            {displayWords.map((w, idx) => {
                // Per-word random offset only (chunk position is on the container)
                const wordSeed = displayWords[0].startTime + idx * 7.13;
                const random = (offset: number) => {
                    const x = Math.sin(wordSeed + offset) * 10000;
                    return x - Math.floor(x);
                };

                const wordConfig: WordLayoutConfig = {
                    id: `${config.id}-w${idx}`,
                    x: (random(1) - 0.5) * baseSpread * 2,
                    y: (random(2) - 0.5) * baseSpread * 2,
                    rotate: (random(3) - 0.5) * baseRotate * 2,
                    scale: wordScale,
                    marginBottom: '0',
                    alignSelf: 'auto',
                    passedRotate: (random(8) - 0.5) * 20,
                };

                return (
                    <GlowWord
                        key={`${w.text}-${idx}`}
                        word={w}
                        config={wordConfig}
                        currentTime={currentTime}
                        theme={theme}
                        layoutVariants={layoutVariants}
                        bodyVariants={bodyVariants}
                        baseColor={baseColor}
                        activeColor={getActiveColor(w.text, theme)}
                        renderProfile={renderProfile}
                        isChorus={isChorus}
                        fontSize={fontSize}
                        layoutStyle={PARTITA_WORD_LAYOUT_STYLE}
                    />
                );
            })}
        </motion.div>
    );
};
