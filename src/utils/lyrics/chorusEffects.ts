import type { Line, LyricData } from '../../types';
import type { ChorusRange } from '../../types/onlineMusic';
import { detectChorusLines } from '../chorusDetector';

const CHORUS_EFFECTS: Array<'bars' | 'circles' | 'beams'> = ['bars', 'circles', 'beams'];

export const applyDetectedChorusEffects = (
    lyrics: LyricData,
    mainLrc: string,
    random: () => number = Math.random
): LyricData => {
    const chorusLines = detectChorusLines(mainLrc);
    if (chorusLines.size === 0) {
        return lyrics;
    }

    const effectMap = new Map<string, 'bars' | 'circles' | 'beams'>();
    chorusLines.forEach(text => {
        const index = Math.floor(random() * CHORUS_EFFECTS.length) % CHORUS_EFFECTS.length;
        effectMap.set(text, CHORUS_EFFECTS[index]);
    });

    return {
        ...lyrics,
        lines: lyrics.lines.map(line => {
            const text = line.fullText.trim();
            if (!chorusLines.has(text)) {
                return line;
            }

            return {
                ...line,
                isChorus: true,
                chorusEffect: effectMap.get(text),
                chorusOrigin: 'text' as const,
            };
        })
    };
};

export type { ChorusRange };

/**
 * 区间与行有交集才应用。由旧歌词行回推的区间保留原有来源，不能把重复文本变成可靠刻度。
 */
export const applyChorusRangesByTime = (
    lyrics: LyricData,
    chorusRanges: ChorusRange[],
    random: () => number = Math.random,
    origin: NonNullable<Line['chorusOrigin']> = 'source',
): LyricData => {
    if (!chorusRanges || chorusRanges.length === 0) {
        return lyrics;
    }

    const ranges = chorusRanges.filter(({ startTime, endTime }) =>
        Number.isFinite(startTime) && Number.isFinite(endTime) && startTime >= 0 && endTime > startTime);
    const rangeEffects = ranges.map(() => {
        const index = Math.floor(random() * CHORUS_EFFECTS.length) % CHORUS_EFFECTS.length;
        return CHORUS_EFFECTS[index];
    });

    let matched = false;
    const lines = lyrics.lines.map(line => {
        const validLine = Number.isFinite(line.startTime) && Number.isFinite(line.endTime) && line.endTime > line.startTime;
        const index = validLine
            ? ranges.findIndex(range => line.startTime < range.endTime && line.endTime > range.startTime)
            : -1;
        if (index >= 0) {
            matched = true;
            return { ...line, isChorus: true, chorusEffect: rangeEffects[index], chorusOrigin: origin };
        }
        // 借用的区间命中时，区间外的猜测也要撤回。若完全没有交集，下面原样返回整份歌词。
        if (origin === 'source' && line.isChorus && line.chorusOrigin !== 'source') {
            const { isChorus, chorusEffect, chorusOrigin, ...rest } = line;
            return rest;
        }
        return line;
    });
    if (!matched) return lyrics;
    return { ...lyrics, lines, sourceChorusRanges: origin === 'source' ? ranges : undefined };
};

/** 只取首个来源标注的副歌，起点不能早于与之重叠的歌词行或来源区间。 */
export const findSourceChorusStart = (lyrics: LyricData | null | undefined): number | null => {
    const line = lyrics?.lines.find(item => item.isChorus && item.chorusOrigin === 'source');
    if (!line || !Number.isFinite(line.startTime)) return null;
    const range = lyrics?.sourceChorusRanges?.find(item => line.startTime < item.endTime && line.endTime > item.startTime);
    return range ? Math.max(line.startTime, range.startTime) : line.startTime;
};

