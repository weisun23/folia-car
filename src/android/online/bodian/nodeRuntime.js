import { Buffer } from 'buffer/';
import pako from 'pako';

// 波点仅需要同步 gzip 解码和不可调用的 HTTPS 默认出口，不开放其他 Node 能力。
export const gunzipSync = (value, { maxOutputLength = 8 * 1024 * 1024 } = {}) => {
    const chunks = [];
    let size = 0;
    const decoder = new pako.Inflate();
    decoder.onData = chunk => {
        size += chunk.length;
        if (size > maxOutputLength) throw new RangeError('Bodian decompressed response exceeded the size limit');
        chunks.push(Buffer.from(chunk));
    };
    decoder.push(value, true);
    if (decoder.err || !decoder.ended) throw new Error('Bodian gzip response is invalid');
    return Buffer.concat(chunks);
};

export const request = () => { throw new Error('Bodian requires the private request transport'); };
export default { gunzipSync, request };
