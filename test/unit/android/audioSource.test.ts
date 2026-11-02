import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/android/nativeBridge', () => ({ FoliaCar: {} }));
import { resolveNativeAudioSource } from '../../../src/android/cache';

// 原生播放边界只升级已核验的公共音频 CDN，签名参数与 JS 来源身份保持原样。
describe('Android 音频来源协议', () => {
    it.each(['sjy6', 'dl', 'isure'])('已核验的 %s CDN 完整音频和试听都以 HTTPS 交给原生', async host => {
        for (const filename of ['M500fixturefixture.mp3', 'RS02fixture.mp3']) {
            const source = `http://${host}.stream.qqmusic.qq.com/${filename}?vkey=fixture%2Bsignature%3D&fromtag=0&empty=&dup=1&dup=2#part`;
            await expect(resolveNativeAudioSource(source)).resolves.toBe(source.replace('http:', 'https:'));
        }
    });

    it.each([
        'https://sjy6.stream.qqmusic.qq.com/RS02fixture.mp3?vkey=fixture',
        'http://192.168.1.2:4533/rest/stream?id=fixture',
        'http://music.home/rest/stream?id=fixture',
        'http://sjy6.stream.qqmusic.qq.com.attacker.test/file.mp3',
        'http://sjy6.stream.qqmusic.qq.com@attacker.test/file.mp3',
        'http://user:fixture@sjy6.stream.qqmusic.qq.com/file.mp3',
        'http://sjy6.stream.qqmusic.qq.com:8080/file.mp3',
        'http://unknown.stream.qqmusic.qq.com/file.mp3',
        'http://unknown.tc.qq.com/file.mp3',
        'file:///music/fixture.mp3',
        'content://media/external/audio/media/1',
    ])('其他来源不改变协议或内容：%s', async source => {
        await expect(resolveNativeAudioSource(source)).resolves.toBe(source);
    });
});
