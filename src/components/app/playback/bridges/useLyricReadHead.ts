import { useEffect } from 'react';
import { usePlaybackStore } from '../../../../stores/usePlaybackStore';
import { lyricCurrentTime } from '../../../../stores/motionSignals';
import { readLyricOffset } from '../../../../utils/lyrics/lyricOffsetMemory';

// 歌曲切换时恢复手动偏移，预览片段及恢复定位由音源时钟继续同步。
export function useLyricReadHead(globalLyricTimelineOffsetMs: number): void {
    const songId = usePlaybackStore(state => state.currentSong?.id);
    const setLyricTimelineOffsetMs = usePlaybackStore(state => state.setLyricTimelineOffsetMs);
    useEffect(() => {
        const nextOffsetMs = readLyricOffset(songId);
        setLyricTimelineOffsetMs(nextOffsetMs);
        lyricCurrentTime.set(-(nextOffsetMs + globalLyricTimelineOffsetMs) / 1000);
        console.log('[Lyrics] 恢复歌曲歌词偏移', { songId, nextOffsetMs });
        // 设备偏移调整由现有控制入口处理，切歌才重置读头。
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [songId]);
}
