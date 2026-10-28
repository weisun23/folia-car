declare module 'virtual:android-music-apis' {
    export function requestNetease(path: string, params: Record<string, unknown>): Promise<{ status: number; body: any; cookie: string[] }>;
}
