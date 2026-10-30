import { createRequire } from 'node:module';
import path from 'node:path';
import { createPrivateKey as nodePrivateKey, createPublicKey, generateKeyPairSync as nodeKeyPair, verify } from 'node:crypto';
import { build } from 'esbuild';
import { beforeAll, describe, expect, it } from 'vitest';
import * as crypto from '../../../src/android/online/qishui/nodeCrypto.js';

// 编译真实协议包，确保 CSR 和账号签名使用浏览器 shim 后仍能被 Node 独立验证。
const require = createRequire(import.meta.url);
let protocol: { createQishuiGuard(): { guardKey: string; csr: string }; qishuiGuardHeaders(credential: object, path: string): Record<string, string> };
beforeAll(async () => {
    const result = await build({ stdin: { contents: `module.exports = require(${JSON.stringify(path.join(path.dirname(require.resolve('qishui-music-api')), 'src/protocol.cjs'))});`, resolveDir: process.cwd() }, bundle: true, write: false, platform: 'browser', format: 'cjs',
        inject: [path.resolve('src/android/online/qishui/bufferGlobals.js')],
        plugins: [{ name: 'qishui-crypto', setup(builder) { builder.onResolve({ filter: /^node:crypto$/ }, () => ({ path: path.resolve('src/android/online/qishui/nodeCrypto.js') })); } }] });
    const module = { exports: {} };
    new Function('module', 'exports', result.outputFiles[0].text)(module, module.exports);
    protocol = module.exports as typeof protocol;
});
const tlv = (bytes: Buffer, start: number) => {
    let cursor = start + 1, length = bytes[cursor++];
    if (length & 0x80) { const count = length & 0x7f; length = 0; for (let i = 0; i < count; i++) length = length * 256 + bytes[cursor++]; }
    return { start: cursor, end: cursor + length };
};

describe('汽水专用同步密码适配', () => {
    it('MD5 与随机 UUID 保持原包需要的语义', () => {
        expect(crypto.createHash('md5').update('com.luna.music.car').digest('hex')).toBe('82a0737a3f8d93d9958c8a7938bbc365');
        expect(crypto.randomUUID()).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
        expect(crypto.randomBytes(16)).toHaveLength(16);
    });
    it('生成的 P256 PKCS8/SPKI 与 SHA256 DER 签名可被 Node 读取', () => {
        const pair = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
        const pem = pair.privateKey.export({ type: 'pkcs8', format: 'pem' });
        const publicKey = createPublicKey({ key: pair.publicKey.export({ type: 'spki', format: 'der' }), type: 'spki', format: 'der' });
        expect(nodePrivateKey(pem).asymmetricKeyDetails?.namedCurve).toBe('prime256v1');
        const message = Buffer.from('互操作签名');
        expect(verify('sha256', message, publicKey, crypto.sign('sha256', message, crypto.createPrivateKey(pem)))).toBe(true);
    });
    it('读取 Node 生成的账号私钥，拒绝其他曲线和无效编码', () => {
        const pair = nodeKeyPair('ec', { namedCurve: 'prime256v1' });
        const key = crypto.createPrivateKey(pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString());
        const message = Buffer.from('existing-account');
        expect(verify('sha256', message, pair.publicKey, crypto.sign('sha256', message, key))).toBe(true);
        const wrong = nodeKeyPair('ec', { namedCurve: 'secp384r1' });
        expect(() => crypto.createPrivateKey(wrong.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString())).toThrow();
        expect(() => crypto.createPrivateKey('invalid')).toThrow();
    });
    it('真实原包生成有效 CSR 与 ticket-guard 签名', () => {
        const guard = protocol.createQishuiGuard();
        const pem = Buffer.from(guard.csr, 'base64').toString();
        const csr = Buffer.from(pem.replace(/-----[^\n]+-----|\s/g, ''), 'base64');
        const outer = tlv(csr, 0), info = tlv(csr, outer.start), algorithm = tlv(csr, info.end), signature = tlv(csr, algorithm.end);
        expect(verify('sha256', csr.subarray(outer.start, info.end), createPublicKey(guard.guardKey), csr.subarray(signature.start + 1, signature.end))).toBe(true);
        const headers = protocol.qishuiGuardHeaders({ ...guard, ticket: 'fixture-ticket', guardCert: 'fixture-cert', guardTsSign: 'fixture-ts' }, '/me/info/');
        const signed = JSON.parse(Buffer.from(headers['bd-ticket-guard-client-data'], 'base64').toString());
        expect(verify('sha256', Buffer.from(`ticket=fixture-ticket&path=/api/luna/v1/platform/me/info/&timestamp=${signed.timestamp}`), createPublicKey(guard.guardKey), Buffer.from(signed.req_sign, 'base64'))).toBe(true);
    });
});
