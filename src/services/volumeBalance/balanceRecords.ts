import type { SongResult } from '../../types';
import { getFromCache, saveToCache } from '../db';
import { getPlaybackAnalysisKey } from '../playbackRecovery/representationRegistry';
import { whyNotTheSongPlayed } from '../wholeSongCheck';
import { isAudible, TYPICAL_SIZE, VOLUME_BALANCE_TARGET_DB, whyNotWholePlay, type MeasuredLoudness, type MeteredPlay } from './balanceRules';

// src/services/volumeBalance/balanceRecords.ts
// What the volume balance knows of each song, in records of its own (cache keys volume_balance_*, their own
// 智能平衡数据 category on the storage page): the file's measured loudness, the loudness learned from a whole play, and the gains
// of the last whole readings for the typical guess. Read straight from the cache when a song starts or
// 预取只读取已有独立响度记录，实时整首播放结束后再学习并保存。

export const VOLUME_BALANCE_KEY_PREFIX = 'volume_balance_';
const TYPICAL_KEY = `${VOLUME_BALANCE_KEY_PREFIX}typical`;
const recordKey = (analysisKey: string) => `${VOLUME_BALANCE_KEY_PREFIX}${analysisKey}`;
/** 限制运行时响度缓存数量，每条只保留必要数值。 */
const MAX_RECORDS = 200;

export interface BalanceRecord {
    /** The file decoded and measured whole. */
    file?: MeasuredLoudness;
    /** Learned from a whole play. */
    played?: MeasuredLoudness;
}

/** By analysis key; null when the cache was read and holds nothing. */
const records = new Map<string, BalanceRecord | null>();
const loading = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();
let typical: Array<{ key: string; gainDb: number }> = [];
let typicalLoad: Promise<void> | null = null;
/** Moved on by each clear: a read begun before it writes nothing after it. */
let generation = 0;

const capped = <T>(map: Map<string, T>, key: string, value: T) => {
    map.delete(key);
    map.set(key, value);
    while (map.size > MAX_RECORDS) {
        const oldest = map.keys().next().value;
        if (oldest === undefined) break;
        map.delete(oldest);
    }
};

/** Told each time a song's record is read back or gains a reading. */
export const onBalanceRecord = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
};

export const getBalanceRecord = (song: SongResult): BalanceRecord | null => records.get(getPlaybackAnalysisKey(song)) ?? null;

const loadTypical = () => {
    const at = generation;
    typicalLoad ??= getFromCache<Array<{ key: string; gainDb: number }>>(TYPICAL_KEY).then((stored) => {
        if (at !== generation || !Array.isArray(stored)) return;
        const noted = new Set(typical.map(entry => entry.key));
        typical = [...stored.filter(entry => !noted.has(entry.key)), ...typical].slice(-TYPICAL_SIZE);
    });
    return typicalLoad;
};

/** The gains of the last whole-track readings, oldest first. */
export const typicalGains = (): number[] => typical.map(entry => entry.gainDb);

/** Counts a whole-track reading's gain (target minus loudness) into the typical guess, once per song. */
export const noteWholeReading = (analysisKey: string, gainDb: number): void => {
    if (typical.some(entry => entry.key === analysisKey && Math.abs(entry.gainDb - gainDb) < 0.01)) return;
    typical = [...typical.filter(entry => entry.key !== analysisKey), { key: analysisKey, gainDb }].slice(-TYPICAL_SIZE);
    const at = generation;
    void loadTypical().then(() => (at === generation ? saveToCache(TYPICAL_KEY, typical) : undefined));
};

const remember = (analysisKey: string, record: BalanceRecord | null) => {
    capped(records, analysisKey, record);
    if (record) listeners.forEach(listener => listener());
};

const readRecord = async (analysisKey: string): Promise<BalanceRecord | null> => {
    if (records.has(analysisKey)) return records.get(analysisKey) ?? null;
    const stored = await getFromCache<BalanceRecord>(recordKey(analysisKey));
    return stored && (stored.file || stored.played) ? stored : null;
};

const publish = async (analysisKey: string, kind: keyof BalanceRecord, measured: MeasuredLoudness) => {
    if (!isAudible(measured)) {
        console.log(`[VolumeBalance] no ${kind} reading kept for ${analysisKey}: silence`);
        return;
    }
    const at = generation;
    const record = { ...(await readRecord(analysisKey)), ...records.get(analysisKey), [kind]: measured };
    if (at !== generation) return;
    remember(analysisKey, record);
    noteWholeReading(analysisKey, VOLUME_BALANCE_TARGET_DB - measured.loudness);
    await saveToCache(recordKey(analysisKey), record);
};

/** 读取歌曲已有的独立响度记录；清空缓存前发起的读取不回填。 */
export const loadBalanceRecord = (song: SongResult): Promise<void> => {
    void loadTypical();
    const analysisKey = getPlaybackAnalysisKey(song);
    if (records.has(analysisKey)) return Promise.resolve();
    const running = loading.get(analysisKey);
    if (running) return running;
    const at = generation;
    const load: Promise<void> = (async () => {
        const stored = await readRecord(analysisKey);
        if (at !== generation || records.has(analysisKey)) return;
        remember(analysisKey, stored);
    })().catch((error) => {
        console.warn('[VolumeBalance] reading a stored record failed', error);
    }).finally(() => {
        if (loading.get(analysisKey) === load) loading.delete(analysisKey);
    });
    loading.set(analysisKey, load);
    return load;
};

/**
 * Forgets the records and the typical list held in memory, and drops the reads still under way, so nothing
 * is written back. Called before their storage is cleared, so a write already sent lands before the clear.
 */
export const clearBalanceRuntime = (): void => {
    generation += 1;
    records.clear();
    loading.clear();
    typical = [];
    typicalLoad = null;
};

const peakDb = (peak: number) => (peak > 0 ? `${(20 * Math.log10(peak)).toFixed(1)} dBFS` : 'silent');

/** Keeps what a deck heard as the song's learned reading, if it heard the song whole. */
export const learnPlayedSong = (song: SongResult, play: MeteredPlay | null, element: HTMLAudioElement): void => {
    if (!play) return;
    const duration = element.duration;
    const whyNot = whyNotWholePlay(play, {
        duration,
        clip: whyNotTheSongPlayed(song, element.currentSrc || null, duration),
    });
    if (whyNot) {
        console.log(
            `[VolumeBalance] not learned "${song.name}": ${whyNot}, heard ${play.heardSec.toFixed(1)}s`
            + ` from ${play.fromSec.toFixed(1)}s to ${play.toSec.toFixed(1)}s of ${Number.isFinite(duration) ? duration.toFixed(1) : '?'}s`,
        );
        return;
    }
    const analysisKey = getPlaybackAnalysisKey(song);
    const file = records.get(analysisKey)?.file;
    console.log(
        `[VolumeBalance] learned "${song.name}": ${play.loudness.toFixed(1)} LUFS, peak ${peakDb(play.peak)}`
        + `${file ? `, ${(play.loudness - file.loudness).toFixed(1)} dB from the file analysis` : ''}`,
    );
    void publish(analysisKey, 'played', { loudness: play.loudness, peak: play.peak });
};
