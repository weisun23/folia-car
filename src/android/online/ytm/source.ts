// 官方视频播放的应用内控制标识，只由 Android 前台播放器接收。
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const CONTROL_SOURCE = /^folia-youtube:\/\/watch\/([A-Za-z0-9_-]{11})$/;

export const officialYoutubeSource = (videoId: string): string => {
    if (!VIDEO_ID.test(videoId)) throw new Error('Invalid YouTube video ID');
    return `folia-youtube://watch/${videoId}`;
};

export const isOfficialYoutubeSource = (source: string): boolean => CONTROL_SOURCE.test(source);
