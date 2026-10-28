import { Buffer } from 'buffer/';
import pako from 'pako';

// 上游临时文件在 APK 中映射到 WebView 私有持久存储，不访问任意文件系统路径。
const storageKey = path => `folia_android_music:${String(path).split('/').pop()}`;
export const readFileSync = path => {
    const value = globalThis.localStorage?.getItem(storageKey(path));
    if (value !== null && value !== undefined) return value;
    if (String(path).endsWith('anonymous_token')) return '';
    throw new Error(`音乐协议缓存不存在：${String(path).split('/').pop()}`);
};
export const writeFileSync = (path, value) => globalThis.localStorage?.setItem(storageKey(path), String(value));
export const existsSync = path => globalThis.localStorage?.getItem(storageKey(path)) != null;
export const gzipSync = value => Buffer.from(pako.gzip(value));
export const gunzipSync = value => Buffer.from(pako.ungzip(value));
export const tmpdir = () => '/music';
export const resolve = (...parts) => parts.join('/').replaceAll('/./', '/');
export const join = resolve;
export const Agent = class { constructor() {} };
export const resolveProxy = () => null;
export const URL = globalThis.URL;
export const URLSearchParams = globalThis.URLSearchParams;
export default { readFileSync, writeFileSync, existsSync, tmpdir, resolve, join, Agent, URL, URLSearchParams, gzipSync, gunzipSync, resolveProxy };
