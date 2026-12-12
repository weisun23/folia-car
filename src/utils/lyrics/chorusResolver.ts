import type { ChorusRange, OnlineProviderId, ProviderLyricsResult } from '../../types/onlineMusic';
import { applyDetectedChorusEffects, applyChorusRangesByTime } from './chorusEffects';

// src/utils/lyrics/chorusResolver.ts

export interface ResolveProviderLyricsChorusOptions {
    providerId: OnlineProviderId;
    songId: number | string;
    fetchChorusRanges?: () => Promise<ChorusRange[]>;
}

export interface ResolvedProviderLyricsChorus {
    result: ProviderLyricsResult;
    mode: 'none' | 'existing' | 'native' | 'text';
}

// Resolves chorus metadata only after the active provider has assembled its complete lyric result.
export const resolveProviderLyricsChorus = async (
    providerResult: ProviderLyricsResult,
    options: ResolveProviderLyricsChorusOptions,
): Promise<ResolvedProviderLyricsChorus> => {
    const lyrics = providerResult.lyrics;
    if (!lyrics) {
        return { result: providerResult, mode: 'none' };
    }

    // 已有的来源标注优先。自动匹配时借到的区间可以替换重复文字的猜测，无须重新获取歌词。
    const hasMarks = lyrics.lines.some(line => line.isChorus);
    const hasSource = lyrics.lines.some(line => line.isChorus && line.chorusOrigin === 'source');
    if (hasSource || (hasMarks && !providerResult.chorusRanges?.length && !options.fetchChorusRanges)) {
        console.log(`[ChorusResolver] provider=${options.providerId} song=${options.songId} using existing chorus markers`);
        return { result: providerResult, mode: 'existing' };
    }

    let chorusRanges = providerResult.chorusRanges ?? [];
    if (chorusRanges.length === 0 && options.fetchChorusRanges) {
        try {
            chorusRanges = await options.fetchChorusRanges();
        } catch (error) {
            console.warn(`[ChorusResolver] provider=${options.providerId} song=${options.songId} native chorus request failed; falling back to text detection`, error);
        }
    }

    if (chorusRanges.length > 0) {
        const applied = applyChorusRangesByTime(lyrics, chorusRanges);
        if (applied === lyrics) {
            console.log('[ChorusResolver] 副歌区间未命中，保留原歌词', { providerId: options.providerId, count: chorusRanges.length });
            return { result: providerResult, mode: hasMarks ? 'existing' : 'none' };
        }
        console.log(`[ChorusResolver] provider=${options.providerId} song=${options.songId} applied ${chorusRanges.length} native chorus range(s)`);
        return {
            result: {
                ...providerResult,
                lyrics: applied,
                chorusRanges,
            },
            mode: 'native',
        };
    }

    if (hasMarks) return { result: providerResult, mode: 'existing' };

    const sourceText = providerResult.mainText?.trim()
        || providerResult.wordByWordText?.trim()
        || lyrics.lines.map(line => `[00:00.00]${line.fullText}`).join('\n');
    console.log(`[ChorusResolver] provider=${options.providerId} song=${options.songId} native chorus unavailable or empty; applied text fallback`);
    return {
        result: {
            ...providerResult,
            lyrics: applyDetectedChorusEffects(lyrics, sourceText),
            chorusRanges: [],
        },
        mode: 'text',
    };
};
