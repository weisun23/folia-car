// 两家使用标准 Cookie 的接口共用解析，值中的等号和响应 Cookie 属性必须保真。
export const cookiePairs = (value: string): Map<string, string> => new Map(value.split(';').flatMap(part => {
    const index = part.indexOf('='); return index > 0 ? [[part.slice(0, index).trim(), part.slice(index + 1).trim()] as [string, string]] : [];
}));
export const mergeCookies = (existing: string, incoming: string[]): string => {
    const pairs = cookiePairs(existing);
    for (const cookie of incoming) { const first = cookie.split(';')[0]; for (const [name, value] of cookiePairs(first)) { if (value) pairs.set(name, value); else pairs.delete(name); } }
    return [...pairs].map(([name, value]) => `${name}=${value}`).join('; ');
};
