import { useEffect, useMemo, useRef } from 'react';

// src/components/app/playback/bridges/useTransportCommandRefs.ts
//
// 系统媒体会话通过这些稳定引用调用最新播放控制。

// Kept as the consumers' exact signatures rather than a widened union: the bridges' ref types are
// what they are, and widening here would only move the mismatch to their call sites.
type TransportCommandRefsParams = {
    resumePlayback: () => Promise<void>;
    pausePlayback: () => void;
    handlePrevTrack: () => void;
    handleNextTrack: (options?: never) => Promise<void>;
};

export const useTransportCommandRefs = ({
    resumePlayback,
    pausePlayback,
    handlePrevTrack,
    handleNextTrack,
}: TransportCommandRefsParams) => {

    const mediaSessionPlayRef = useRef(resumePlayback);
    const mediaSessionPauseRef = useRef(pausePlayback);
    const mediaSessionPrevRef = useRef(handlePrevTrack);
    const mediaSessionNextRef = useRef(handleNextTrack);

    useEffect(() => {
        mediaSessionPlayRef.current = resumePlayback;
    }, [resumePlayback]);

    useEffect(() => {
        mediaSessionPauseRef.current = pausePlayback;
    }, [pausePlayback]);

    useEffect(() => {
        mediaSessionPrevRef.current = handlePrevTrack;
    }, [handlePrevTrack]);

    useEffect(() => {
        mediaSessionNextRef.current = handleNextTrack;
    }, [handleNextTrack]);

    // Refs are stable, so the container is built once.
    return useMemo(() => ({
        mediaSessionPlayRef,
        mediaSessionPauseRef,
        mediaSessionPrevRef,
        mediaSessionNextRef,
    }), []);
};
