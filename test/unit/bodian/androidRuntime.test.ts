import { describe, expect, it } from 'vitest';
import { gzipSync as compress } from 'node:zlib';
import { gunzipSync, request } from '@/android/online/bodian/nodeRuntime.js';

// 波点原包依赖同步 gzip 的解压上限，不能只限制压缩后的 HTTP 字节数。
describe('波点限定 Node 能力', () => {
    it('解压真实 gzip并保留UTF8', () => {
        expect(gunzipSync(compress('生日快乐'), { maxOutputLength: 64 }).toString('utf8')).toBe('生日快乐');
    });
    it('超过解压上限时拒绝压缩数据', () => {
        expect(() => gunzipSync(compress('x'.repeat(100000)), { maxOutputLength: 32 })).toThrow();
    });
    it('损坏gzip不能返回部分内容', () => {
        expect(() => gunzipSync(new Uint8Array([0x1f, 0x8b, 0x01]))).toThrow();
    });
    it('未注入私有传输时禁止直接HTTPS请求', () => {
        expect(() => request()).toThrow('private');
    });
});
