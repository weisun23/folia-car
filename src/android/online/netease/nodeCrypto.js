import { Buffer } from 'buffer/';
import CryptoJS from 'crypto-js';
import forge from 'node-forge';
import { x25519 } from '@noble/curves/ed25519';
import { ecb, gcm } from '@noble/ciphers/aes';
import { chacha20poly1305 } from '@noble/ciphers/chacha';

// 仅适配官方网易协议使用的同步 Node crypto 子集，算法与上游版本保持一致。
const bytes = value => Buffer.isBuffer(value) ? value : Buffer.from(value);
export const randomBytes = size => Buffer.from(globalThis.crypto.getRandomValues(new Uint8Array(size)));
export const createHash = algorithm => {
    const hash = { sha256: CryptoJS.algo.SHA256, md5: CryptoJS.algo.MD5, sha1: CryptoJS.algo.SHA1 }[algorithm]?.create();
    if (!hash) throw new Error(`不支持的摘要：${algorithm}`);
    return { update(value) { hash.update(CryptoJS.enc.Hex.parse(bytes(value).toString('hex'))); return this; }, digest(encoding) { const output = Buffer.from(hash.finalize().toString(), 'hex'); return encoding ? output.toString(encoding) : output; } };
};
export const createHmac = (algorithm, key) => {
    if (algorithm !== 'sha256') throw new Error(`不支持的 HMAC：${algorithm}`);
    const parts = [];
    return { update(value) { parts.push(bytes(value)); return this; }, digest(encoding) {
        const result = CryptoJS.HmacSHA256(CryptoJS.enc.Hex.parse(Buffer.concat(parts).toString('hex')), CryptoJS.enc.Hex.parse(bytes(key).toString('hex')));
        const output = Buffer.from(result.toString(), 'hex'); return encoding ? output.toString(encoding) : output;
    } };
};
export const createPublicKey = options => options.type === 'spki' ? bytes(options.key).subarray(-32) : forge.pki.publicKeyFromAsn1(forge.asn1.fromDer(bytes(options.key).toString('binary')));
export const publicDecrypt = (key, input) => Buffer.from(key.encrypt(bytes(input).toString('binary'), 'NONE').replace(/^\x00\x01\xff+\x00/, ''), 'binary');
export const generateKeyPairSync = algorithm => {
    if (algorithm !== 'x25519') throw new Error(`不支持的密钥算法：${algorithm}`);
    const privateKey = randomBytes(32);
    return { privateKey, publicKey: { export: () => Buffer.concat([Buffer.from('302a300506032b656e032100', 'hex'), x25519.getPublicKey(privateKey)]) } };
};
export const diffieHellman = ({ privateKey, publicKey }) => Buffer.from(x25519.getSharedSecret(privateKey, publicKey));
const cipher = (algorithm, key, iv, decrypt) => {
    const chunks = []; let aad; let tag; let outputTag;
    return {
        update(value) { chunks.push(bytes(value)); return Buffer.alloc(0); },
        setAAD(value) { aad = bytes(value); return this; },
        setAuthTag(value) { tag = bytes(value); return this; },
        getAuthTag() { if (!outputTag) throw new Error('认证标签尚未生成'); return outputTag; },
        final() {
            const input = Buffer.concat(chunks);
            if (/^aes-(128|192|256)-ecb$/.test(algorithm)) return Buffer.from(decrypt ? ecb(bytes(key)).decrypt(input) : ecb(bytes(key)).encrypt(input));
            const engine = algorithm === 'chacha20-poly1305' ? chacha20poly1305(bytes(key), bytes(iv), aad) : /^aes-(128|256)-gcm$/.test(algorithm) ? gcm(bytes(key), bytes(iv), aad) : null;
            if (!engine) throw new Error(`不支持的加密算法：${algorithm}`);
            if (decrypt) return Buffer.from(engine.decrypt(Buffer.concat([input, tag ?? Buffer.alloc(0)])));
            const result = Buffer.from(engine.encrypt(input)); outputTag = result.subarray(-16); return result.subarray(0, -16);
        },
    };
};
export const createCipheriv = (algorithm, key, iv) => cipher(algorithm, key, iv, false);
export const createDecipheriv = (algorithm, key, iv) => cipher(algorithm, key, iv, true);
export default { randomBytes, createHash, createHmac, createPublicKey, publicDecrypt, generateKeyPairSync, diffieHellman, createCipheriv, createDecipheriv };
