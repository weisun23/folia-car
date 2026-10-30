import { Buffer } from 'buffer/';
import CryptoJS from 'crypto-js';
import { p256 } from '@noble/curves/p256';

// 仅适配锁定汽水包实际使用的 Node crypto 子集；随机数来自 WebView 的系统 CSPRNG。
export const randomBytes = size => Buffer.from(globalThis.crypto.getRandomValues(new Uint8Array(size)));
export const randomUUID = () => {
    const value = randomBytes(16);
    value[6] = (value[6] & 15) | 64;
    value[8] = (value[8] & 63) | 128;
    const hex = value.toString('hex');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};
export const createHash = algorithm => {
    if (algorithm !== 'md5') throw new Error('Unsupported Qishui digest');
    const hash = CryptoJS.algo.MD5.create();
    return {
        update(value) { hash.update(CryptoJS.enc.Hex.parse(Buffer.from(value).toString('hex'))); return this; },
        digest(encoding) { const value = Buffer.from(hash.finalize().toString(), 'hex'); return encoding ? value.toString(encoding) : value; },
    };
};
const algorithm = Buffer.from('301306072a8648ce3d020106082a8648ce3d030107', 'hex');
const spkiPrefix = Buffer.from('3059301306072a8648ce3d020106082a8648ce3d030107034200', 'hex');
const pkcs8Prefix = Buffer.from('3041020100301306072a8648ce3d020106082a8648ce3d030107042730250201010420', 'hex');
const pem = bytes => `-----BEGIN PRIVATE KEY-----\n${bytes.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END PRIVATE KEY-----\n`;
const keyObject = scalar => ({
    asymmetricKeyType: 'ec', asymmetricKeyDetails: { namedCurve: 'prime256v1' }, scalar,
    export(options) {
        if (options.type !== 'pkcs8' || options.format !== 'pem') throw new Error('Unsupported Qishui key export');
        return pem(Buffer.concat([pkcs8Prefix, scalar]));
    },
});
/** 汽水只生成 prime256v1；SPKI/PKCS8 使用标准 ASN.1 编码以兼容服务端 CSR。 */
export const generateKeyPairSync = (type, options) => {
    if (type !== 'ec' || options?.namedCurve !== 'prime256v1') throw new Error('Unsupported Qishui key type');
    const scalar = Buffer.from(p256.utils.randomPrivateKey());
    return { privateKey: keyObject(scalar), publicKey: { export(format) {
        if (format.type !== 'spki' || format.format !== 'der') throw new Error('Unsupported Qishui public key export');
        return Buffer.concat([spkiPrefix, Buffer.from(p256.getPublicKey(scalar, false))]);
    } } };
};
const read = (bytes, offset, tag) => {
    if (bytes[offset++] !== tag) throw new Error('Invalid Qishui private key');
    let length = bytes[offset++];
    if (length & 128) {
        const count = length & 127;
        if (!count || count > 2) throw new Error('Invalid Qishui private key');
        length = 0;
        for (let i = 0; i < count; i++) length = length * 256 + bytes[offset++];
    }
    if (!Number.isSafeInteger(length) || offset + length > bytes.length) throw new Error('Invalid Qishui private key');
    return { start: offset, end: offset + length, value: bytes.subarray(offset, offset + length) };
};
/** 恢复当前包持久化的 PKCS8 私钥，先校验算法和标量，不接受其他曲线。 */
export const createPrivateKey = value => {
    if (typeof value !== 'string' || value.length > 16384 || !/^-----BEGIN PRIVATE KEY-----\s+[A-Za-z0-9+/=\s]+-----END PRIVATE KEY-----\s*$/.test(value)) throw new Error('Invalid Qishui private key');
    const bytes = Buffer.from(value.replace(/-----[^\n]+-----|\s/g, ''), 'base64');
    const outer = read(bytes, 0, 0x30), version = read(bytes, outer.start, 2), alg = read(bytes, version.end, 0x30);
    if (outer.end !== bytes.length || version.value.toString('hex') !== '00' || !bytes.subarray(version.end, alg.end).equals(algorithm)) throw new Error('Invalid Qishui private key');
    const wrapped = read(bytes, alg.end, 4), ec = read(wrapped.value, 0, 0x30), ecVersion = read(wrapped.value, ec.start, 2), scalar = read(wrapped.value, ecVersion.end, 4).value;
    if (wrapped.end !== outer.end || ec.end !== wrapped.value.length || ecVersion.value.toString('hex') !== '01' || scalar.length !== 32 || !p256.utils.isValidPrivateKey(scalar)) throw new Error('Invalid Qishui private key');
    return keyObject(Buffer.from(scalar));
};
/** Node 的 sha256 签名先摘要一次，再输出 ECDSA DER；不能重复摘要或输出 P1363。 */
export const sign = (algorithm, data, key) => {
    if (algorithm !== 'sha256' || !key?.scalar) throw new Error('Unsupported Qishui signature');
    return Buffer.from(p256.sign(Buffer.from(data), key.scalar, { prehash: true }).toDERRawBytes());
};
