import { Buffer } from 'buffer/';
import { androidFetch } from './nativeHttp';

// buffer 6 与 Node 24 的差异只补 xeapi 使用的 base64url，不替换官方加密算法。
const originalFrom = Buffer.from.bind(Buffer);
const originalToString = Buffer.prototype.toString;
Buffer.from = (value, encoding, length) => originalFrom(value, encoding === 'base64url' ? 'base64' : encoding, length);
Buffer.prototype.toString = function (encoding, start, end) {
    const value = originalToString.call(this, encoding === 'base64url' ? 'base64' : encoding, start, end);
    return encoding === 'base64url' ? value.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '') : value;
};
export { Buffer, androidFetch };
