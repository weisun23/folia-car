declare module 'virtual:android-music-apis' {
    export function requestKugou(operation: string, params: Record<string, unknown>): Promise<{ status: number; body: any; cookie: string[] }>;
}
