import { PlayerState, type SongResult } from '../../../types';
import { bypassNativeAudioCacheAfterFailure, isNativeRecoveryInterrupted } from '../../../android/nativeAudio';
import { endLoadingToPlay, startLoadingToPlay, usePlaybackStore } from '../../../stores/usePlaybackStore';
import { distrustCachedSongAudio } from '../../../services/playbackRecovery/mediaCacheGuard';
import { logOnlineFailure, mediaFailureOf, type OnlineFailure } from '../../../services/onlineMusic/failure/onlineFailureCase';
import { getOnlineProviderIdForSong, getPlaybackSongKey } from '../../../utils/appPlaybackGuards';
import { askedSongKeyRef, startOfAskedSong } from './currentSong';
import type { OnlineRecovery, OnlineRecoveryOptions } from './restore/createOnlineRecoveryController';
import type { PlaybackFailureSkipOptions } from './start/usePlaybackQueueController';

// src/components/app/playback/handleOnlineMediaFailure.ts
// The player could not play an online song's audio (its media element's `error`): the address is asked
// for once more, and where that cannot help either, why the song does not play is handed to the queue
// (skipAfterPlaybackFailure), which tells it and decides whether to skip.

// The load was stopped on purpose (a new source was set): not a failure.
const MEDIA_ERR_ABORTED = 1;
// 同源重载若再次报错，两个 error 处理器会等待同一个恢复结果，只允许交给队列一次。
const reportedFailures = new WeakSet<OnlineRecovery>();

export interface OnlineMediaFailureInput {
    audioElement: HTMLAudioElement;
    failedSrc: string;
    // An online song (not a local, Navidrome or stage one).
    song: SongResult;
    autoplay: boolean;
    /** 取地址期间用户仍可暂停，提交音源时重新读取播放意图。 */
    shouldAutoplay?: () => boolean;
    recoverOnlinePlaybackSource: (options: OnlineRecoveryOptions) => Promise<OnlineRecovery>;
    skipAfterPlaybackFailure: (shown?: OnlineFailure, options?: PlaybackFailureSkipOptions) => void;
}

export const handleOnlineMediaFailure = async ({
    audioElement,
    failedSrc,
    song,
    autoplay,
    shouldAutoplay,
    recoverOnlinePlaybackSource,
    skipAfterPlaybackFailure,
}: OnlineMediaFailureInput): Promise<void> => {
    // All read before the first wait: by then the element may have a new source, and another song may play.
    const mediaError = audioElement.error;
    if (mediaError?.code === MEDIA_ERR_ABORTED) return;
    const resumeAt = audioElement.currentTime;
    const failedSongKey = getPlaybackSongKey(song);
    // The same song played again keeps its key but is another start: this failure is not about it.
    const failedStart = startOfAskedSong();
    const mediaFailure = mediaFailureOf(mediaError, getOnlineProviderIdForSong(song) ?? undefined);
    logOnlineFailure(mediaFailure);

    // A copy from the media cache that cannot be decoded is not trusted again in this session: the
    // address is asked of the platform, past the cache.
    const isBlob = failedSrc.startsWith('blob:');
    if (isBlob) distrustCachedSongAudio(song);
    // Android完整缓存仍是HTTP URL；下一次实际load须禁读，否则重取地址后仍会读相同坏字节。
    const bypassNativeCache = bypassNativeAudioCacheAfterFailure(audioElement);
    const bypassMediaCache = isBlob || bypassNativeCache;
    const canResume = () => {
        if (!isNativeRecoveryInterrupted(audioElement)) return shouldAutoplay?.() ?? true;
        // 节点处于 error 时普通 pause 事件会被忽略，同步原生已明确撤销的播放意图。
        const live = usePlaybackStore.getState();
        if (live.playerState === PlayerState.PLAYING) live.setPlayerState(PlayerState.PAUSED);
        return false;
    };
    const reportFailure = (result: OnlineRecovery) => {
        if (result.recovered || result.stale || reportedFailures.has(result)) return;
        reportedFailures.add(result);
        skipAfterPlaybackFailure(result.failure ?? mediaFailure, { failedSongKey, failedStart, retry });
    };

    // The retry the listener can press: the address once more (the same file may be asked for again),
    // from where it failed. Failing again, the reason is told again, with this same retry.
    const retry = (): void => {
        if (askedSongKeyRef.current !== failedSongKey || startOfAskedSong() !== failedStart) return;
        // 点击Retry是一次新的起播意图，旧PAUSED不能压制它；之后的Pause仍可同步撤销loading。
        startLoadingToPlay();
        // 手动Retry是新的有界尝试，重新武装同一坏缓存身份的一次禁读。
        if (bypassNativeCache) bypassNativeAudioCacheAfterFailure(audioElement, true);
        void recoverOnlinePlaybackSource({
            force: true, autoplay: true, resumeAt, bypassMediaCache,
            shouldAutoplay: () => {
                const live = usePlaybackStore.getState();
                return (live.isLoadingToPlay || live.playerState === PlayerState.PLAYING) && (shouldAutoplay?.() ?? true);
            },
        })
            .then(retried => {
                if (askedSongKeyRef.current !== failedSongKey || startOfAskedSong() !== failedStart) return;
                // 只清理这次失败的loading，不覆盖用户随后Pause，也不清掉新歌曲/新点播的loading。
                if (!retried.recovered) endLoadingToPlay();
                // 用户已暂停就不再委派跳歌；队列失败处理会写IDLE，不能覆盖随后明确的Pause。
                if (usePlaybackStore.getState().playerState !== PlayerState.PAUSED) reportFailure(retried);
            });
    };

    const recovery = await recoverOnlinePlaybackSource({
        failedSrc, resumeAt, autoplay, bypassMediaCache, shouldAutoplay: canResume,
    });
    if (recovery.recovered || recovery.stale) return;
    // 起播中的自动恢复已被后续Pause撤销，不再用失败跳歌覆盖它；原本未起播的错误仍照常提示。
    if (autoplay && !canResume()) return;
    // An online song that cannot be played says why: what asking for its address again came to, or
    // else the media error's code.
    reportFailure(recovery);
};
