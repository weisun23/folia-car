import type { Dispatch, SetStateAction, MutableRefObject } from 'react';
import type { LyricData, SongResult } from '../../../types';
import { applyLyricLineRules, compileLyricLineRules, lyricsBeforeRules, rememberLyricsBeforeRules, type LyricLineRule } from '../../../utils/lyrics/lyricLineRules';
import { isPureMusicLyricLines } from '../../../utils/lyrics/pureMusic';
import { applyLyricStaffPolicy } from '../../../utils/lyrics/staffCreditsPolicy';
import type { LyricStaffPolicyOptions } from '../../../utils/lyrics/staffCreditsPolicy';
import { ensureLyricDataRenderHints } from '../../../utils/lyrics/renderHints';
import { applyLyricWordSegmentation } from '../../../utils/lyrics/lyricSegmentationRecord';
import { applyAutoWordSegmentation } from '../../../utils/lyrics/icuFolia';
import { getLyricSegmentationRecord } from '../../../stores/useLyricSegmentationStore';
import { applyDetectedChorusEffects, applyChorusRangesByTime } from '../../../utils/lyrics/chorusEffects';
import type { ChorusRange } from '../../../utils/lyrics/chorusEffects';
import { getPlaybackSongKey } from '../../../utils/appPlaybackGuards';

// src/components/app/playback/createLyricsSetter.ts

const getStoredNeteaseLyrics = (song: SongResult | null): LyricData | null => {
    if (!song) return null;

    // Navidrome song
    if ((song as any).isNavidrome) {
        if ((song as any).matchedLyricsSource === 'netease' && (song as any).matchedLyrics) {
            return (song as any).matchedLyrics;
        }
        return null;
    }

    // Online song
    if (song.onlineLyricsState) {
        if (song.onlineLyricsState.matchedLyricsSource === 'netease' && song.onlineLyricsState.onlineOverrideLyrics) {
            return song.onlineLyricsState.onlineOverrideLyrics;
        }
    }

    return null;
};

type CachedChorus = { ranges: ChorusRange[]; origin: 'source' | 'text' };

/** 同曲换源时只借用有依据的区间。没有来源的旧标记仍可沿用动画，但不能成为进度条刻度。 */
const readChorusLines = (lyrics: LyricData): CachedChorus | null => {
    const marked = lyrics.lines.filter(line => line.isChorus);
    if (!marked.length) return null;
    const sourced = marked.filter(line => line.chorusOrigin === 'source');
    if (sourced.length && lyrics.sourceChorusRanges?.length) {
        return { ranges: lyrics.sourceChorusRanges, origin: 'source' };
    }
    return {
        ranges: (sourced.length ? sourced : marked).map(({ startTime, endTime }) => ({ startTime, endTime })),
        origin: sourced.length ? 'source' : 'text',
    };
};

// Creates the App-level lyric setter that applies filtering and render-hint normalization.
// The staff-credit policy stays here rather than in the parser: it is a display decision that
// depends on the finished timeline, and the parse/cache layer must not bake it in.
export const createLyricsSetter = (
    setLyricsState: Dispatch<SetStateAction<LyricData | null>>,
    lyricLineRules: readonly LyricLineRule[],
    currentSongFullRef?: MutableRefObject<SongResult | null>,
    staffOptions?: LyricStaffPolicyOptions,
) => {
    let lastSongId: number | string | null = null;
    let cachedChorus: CachedChorus | null = null;
    const compiledLineRules = compileLyricLineRules(lyricLineRules);

    return (incomingLyrics: LyricData | null) => {
        // Lyrics already on screen (e.g. re-applied after an automix cancel) re-enter from their
        // source before the line rules, so the rules in force now run on them exactly once.
        const nextLyrics = lyricsBeforeRules(incomingLyrics);
        const currentSong = currentSongFullRef?.current ?? null;
        const currentSongId = currentSong ? getPlaybackSongKey(currentSong) : null;

        if (currentSongId === null || currentSongId !== lastSongId) {
            lastSongId = currentSongId;
            cachedChorus = null;
        }

        // 通用过滤是用户的显式指令，先跑；staff 策略只处理它没删掉的开头块。
        // 歌词行整体就是“纯音乐，请欣赏”这类提示语时按无歌词处理（与 provider 判为纯音乐时一致），
        // 让 visualizer 走纯音乐路径，而不是把提示语当歌词渲染。provider 没覆盖到的来源（本地、QQ 等）靠这里兜底。
        let processed = nextLyrics && isPureMusicLyricLines(nextLyrics.lines)
            ? null
            : applyLyricStaffPolicy(applyLyricLineRules(nextLyrics, compiledLineRules), staffOptions);
        if (processed) {
            const incoming = readChorusLines(processed);
            if (incoming?.origin !== 'source' && !cachedChorus && currentSong) {
                const storedLyrics = getStoredNeteaseLyrics(currentSong);
                if (storedLyrics) cachedChorus = readChorusLines(storedLyrics);
            }
            if (incoming && (incoming.origin === 'source' || cachedChorus?.origin !== 'source')) {
                cachedChorus = incoming;
            } else if (cachedChorus) {
                processed = applyChorusRangesByTime(processed, cachedChorus.ranges, Math.random, cachedChorus.origin);
            } else {
                // Fall back to text-based frequency detection
                const rebuildLrcText = processed.lines.map(line => `[00:00.00]${line.fullText}`).join('\n');
                processed = applyDetectedChorusEffects(processed, rebuildLrcText);
            }
            // Word segmentation is baked onto the lines here because visualizers receive lines
            // with no song identity and so cannot look up a per-song override themselves. Last in
            // the chain, so it sees the lines that actually survived filtering.
            processed = applyLyricWordSegmentation(processed, getLyricSegmentationRecord());
            // icu-folia's default split, for every line the saved one does not cover. A no-op until
            // its engines have loaded; useIcuFoliaSegmentation bakes it on afterwards in that case.
            processed = applyAutoWordSegmentation(processed);
            setLyricsState(rememberLyricsBeforeRules({ ...ensureLyricDataRenderHints(processed)! }, nextLyrics!));
        } else {
            setLyricsState(null);
        }
    };
};

/**
 * `change` (a word split) made to lyrics already on screen as one more step of their layout: on the
 * lyrics while retaining the source before the line rules, so lyrics that come back to the setter are filtered once. The
 * lyrics on screen come back as they are when `change` changes nothing.
 */
export const reworkShownLyrics = (
    shown: LyricData | null,
    change: (lyrics: LyricData) => LyricData | null,
): LyricData | null => {
    const source = shown;
    if (!source) return shown;
    const changed = change(source);
    return !changed || changed === source ? shown : rememberLyricsBeforeRules(changed, source);
};
