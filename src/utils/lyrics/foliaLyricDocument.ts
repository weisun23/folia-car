import type { Line, LyricBackgroundVocal, LyricData, Word } from '../../types';
import { ensureLyricDataRenderHints } from './renderHints';
import { isValidWordSegmentation } from './wordSegmentation';

// src/utils/lyrics/foliaLyricDocument.ts
// Folia 自有歌词格式 `.fia` 的导入解析，保留已导出文件及第三方文件兼容。

export const FOLIA_LYRIC_DOCUMENT_FORMAT = 'folia-lyricdata';
export const FOLIA_LYRIC_DOCUMENT_VERSION = 1;
export const FOLIA_LYRIC_FILE_EXTENSION = 'fia';

export type FoliaLyricDocumentSource = 'online' | 'imported' | 'local' | 'embedded' | 'navidrome';

export interface FoliaLyricDocumentSong {
    /** `getPlaybackSongKey` 的结果，例如 `online:netease:123`；只作记录，导入时不用它定位歌曲。 */
    key?: string;
    title?: string;
    artist?: string;
    album?: string;
    durationMs?: number;
}

export interface FoliaLyricDocument {
    format: typeof FOLIA_LYRIC_DOCUMENT_FORMAT;
    version: typeof FOLIA_LYRIC_DOCUMENT_VERSION;
    exportedAt: string;
    song: FoliaLyricDocumentSong;
    source?: FoliaLyricDocumentSource;
    /** 导出时这首歌的手动时间轴偏移。只是元数据：时间轴本身没有被平移。 */
    offsetMs?: number;
    lyrics: LyricData;
}

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object';

const isValidWord = (value: unknown): value is Word => (
    isRecord(value)
    && typeof value.text === 'string'
    && isFiniteNumber(value.startTime)
    && isFiniteNumber(value.endTime)
);

/** 必需字段：缺了哪个都不是一行歌词，整份文件按不认识处理。 */
const isValidLine = (value: unknown): value is Line => (
    isRecord(value)
    && typeof value.fullText === 'string'
    && isFiniteNumber(value.startTime)
    && isFiniteNumber(value.endTime)
    && Array.isArray(value.words)
    && value.words.every(isValidWord)
);

const isValidBackgroundVocal = (value: unknown): value is LyricBackgroundVocal => (
    isRecord(value)
    && typeof value.text === 'string'
    && isFiniteNumber(value.startTime)
    && isFiniteNumber(value.endTime)
    && Array.isArray(value.words)
    && value.words.every(isValidWord)
);

const optionalString = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

/**
 * 可选字段逐个收窄：类型不对的直接丢掉，而不是整份拒收。
 *
 * `.fia` 可能被手改或由第三方生成，而渲染路径对这些字段不设防 —— `translation` 不是字符串时
 * `.trim()` 会抛错，`wordSegments` 不是数组时分词会崩。丢掉一个坏字段只损失那一点信息。
 */
const sanitizeLine = (line: Line): Line => {
    const {
        translation, romanization, wordSegments, alternateTexts, backgroundVocal, backgroundVocals,
        // 派生字段，文件里本不该有；有也丢掉，由 setter 按当前的 icu-folia 重新烘焙。
        autoWordSegments: _autoWordSegments,
        ...rest
    } = line as Line & Record<string, unknown>;
    const words = rest.words.map(word => (
        word.syllables !== undefined && !(Array.isArray(word.syllables) && word.syllables.every(isValidWord))
            ? { text: word.text, startTime: word.startTime, endTime: word.endTime }
            : word
    ));
    const result: Line = {
        ...rest,
        words,
        endTime: Math.max(rest.endTime, rest.startTime),
    };

    const safeTranslation = optionalString(translation);
    if (safeTranslation !== undefined) result.translation = safeTranslation;
    const safeRomanization = optionalString(romanization);
    if (safeRomanization !== undefined) result.romanization = safeRomanization;
    if (isValidWordSegmentation(result.fullText, wordSegments as string[] | undefined)) {
        result.wordSegments = wordSegments as string[];
    }
    if (Array.isArray(alternateTexts)) {
        const kept = alternateTexts.filter(item => isRecord(item) && typeof item.text === 'string' && typeof item.role === 'string');
        if (kept.length > 0) result.alternateTexts = kept as Line['alternateTexts'];
    }
    if (isValidBackgroundVocal(backgroundVocal)) result.backgroundVocal = backgroundVocal;
    if (Array.isArray(backgroundVocals)) {
        const kept = backgroundVocals.filter(isValidBackgroundVocal);
        if (kept.length > 0) result.backgroundVocals = kept;
    }
    return result;
};

/** 只看信封的前几个字节，决定要不要花力气 JSON.parse；普通 LRC/TTML 走不到 parse。 */
export const looksLikeFoliaLyricDocument = (text: string): boolean => {
    const trimmed = text.replace(/^\uFEFF/, '').trimStart();
    return trimmed.startsWith('{') && trimmed.includes(`"${FOLIA_LYRIC_DOCUMENT_FORMAT}"`);
};

/**
 * 解析 `.fia` 文本。不是这个格式、版本不认识或结构不对时返回 null，由调用方回退到普通解析。
 * 返回的 LyricData 已补回 renderHints，可以直接交给 setter。
 */
export const parseFoliaLyricDocument = (text: string): LyricData | null => {
    if (!looksLikeFoliaLyricDocument(text)) return null;

    let parsed: unknown;
    try {
        parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch {
        return null;
    }

    if (!parsed || typeof parsed !== 'object') return null;
    const document = parsed as Partial<FoliaLyricDocument>;
    if (document.format !== FOLIA_LYRIC_DOCUMENT_FORMAT) return null;
    if (document.version !== FOLIA_LYRIC_DOCUMENT_VERSION) {
        console.warn('[foliaLyricDocument] Unsupported .fia version:', document.version);
        return null;
    }

    const lyrics = document.lyrics;
    if (!lyrics || typeof lyrics !== 'object' || !Array.isArray(lyrics.lines) || !lyrics.lines.every(isValidLine)) {
        console.warn('[foliaLyricDocument] Malformed .fia lyric payload');
        return null;
    }

    const lines = lyrics.lines.map(sanitizeLine).sort((left, right) => left.startTime - right.startTime);
    return ensureLyricDataRenderHints({
        ...lyrics,
        title: optionalString(lyrics.title),
        artist: optionalString(lyrics.artist),
        isWordByWord: typeof lyrics.isWordByWord === 'boolean' ? lyrics.isWordByWord : undefined,
        lines,
    });
};
