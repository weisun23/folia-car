import type { LocalSong } from '../types';
import type { NativeLocalTrack } from './nativeBridge';

// SAF 曲目的来源保持为持久 content URI，曲库沿用官方数据库和实体目录。
export function mapNativeLocalTrack(track: NativeLocalTrack, rootName: string): LocalSong {
    const title = track.title || track.name.replace(/\.[^.]+$/, '');
    const relativePath = track.relativePath.replace(/\\/g, '/');
    const relativeDirectory = relativePath.includes('/') ? relativePath.slice(0, relativePath.lastIndexOf('/')) : '';
    return {
        id: `android:${track.uri}`, fileName: track.name, filePath: track.uri,
        duration: track.duration, fileSize: track.size, fileLastModified: track.lastModified,
        mimeType: track.mimeType, addedAt: Date.now(), title, titleOrigin: 'import', folderName: relativeDirectory ? `${rootName}/${relativeDirectory}` : rootName,
        importedMetadata: { title, titleSource: track.title ? 'embedded' : 'filename', artistNames: track.artist ? [track.artist] : [], ...(track.album ? { albumName: track.album } : {}) },
        hasLocalLyrics: Boolean(track.lyricText), localLyricsContent: track.lyricText,
        localLyricsFormat: track.lyricFormat === 'lrc' ? undefined : track.lyricFormat,
    };
}

/** 系统目录授权后分批保存，重新扫描时保留用户已匹配的歌词和手动整理信息。 */
export async function importAndroidFolder(expectedRootName?: string): Promise<LocalSong[]> {
    const { FoliaCar } = await import('./nativeBridge');
    const { getLocalSongs, saveLocalSongs, deleteLocalSongs, getFromCache, saveToCache } = await import('../services/db');
    const roots = await getFromCache<Array<{ uri: string; name: string; trackIds?: string[] }>>('android_local_roots') ?? [];
    const savedRoot = expectedRootName ? roots.find(root => root.name === expectedRootName) : null;
    let selected: { uri: string };
    try { selected = savedRoot ?? await FoliaCar.pickDirectory(); }
    catch (error) { if ((error as { code?: string }).code === 'DIRECTORY_CANCELLED') return []; throw error; }
    if (!selected.uri) return [];
    const result = await FoliaCar.scanDirectory({ uri: selected.uri });
    const previous = new Map((await getLocalSongs()).map(song => [song.id, song]));
    const songs = result.songs.map(track => {
        const next = mapNativeLocalTrack(track, result.rootName);
        const old = previous.get(next.id);
        return old ? { ...old, filePath: next.filePath, fileName: next.fileName, duration: next.duration, fileSize: next.fileSize, fileLastModified: next.fileLastModified, folderName: next.folderName, importedMetadata: next.importedMetadata,
            ...(!old.hasManualLyricSelection ? { hasLocalLyrics: next.hasLocalLyrics, localLyricsContent: next.localLyricsContent, localLyricsFormat: next.localLyricsFormat } : {}),
        } : next;
    });
    for (let start = 0; start < songs.length; start += 50) await saveLocalSongs(songs.slice(start, start + 50));
    // 只有成功完成扫描才做差集；用根 URI 记录的 ID，不误删同名目录或其他来源。
    const currentIds = new Set(songs.map(song => song.id));
    const removedIds = (roots.find(root => root.uri === selected.uri)?.trackIds ?? []).filter(id => !currentIds.has(id));
    if (removedIds.length) await deleteLocalSongs(removedIds);
    await saveToCache('android_local_roots', [...roots.filter(root => root.uri !== selected.uri), { uri: selected.uri, name: result.rootName, trackIds: [...currentIds] }]);
    window.dispatchEvent(new CustomEvent('folia-local-music-updated'));
    console.info('[AndroidLibrary] 目录导入完成', { count: songs.length });
    return songs;
}
