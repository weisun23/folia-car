import '../compat/standardRuntime';
import { createPlatformFetch } from './platformFetch';
import { createAndroidQishuiProtocol } from './qishui/qishuiProtocol';
import { createAndroidBodianProtocol } from './bodian/protocol';
import type { QishuiOperation, QishuiParams } from 'qishui-music-api';
import type { BodianOperation, BodianParams } from 'bodian-music-api';

// 该入口只在原生私有上下文运行；会话和网络桥不添加到公开的 Capacitor 页面。
interface PrivateBridge {
    requestHttp(id: string, provider: 'qishui' | 'bodian', json: string): void;
    complete(id: string, json: string): void;
    ready(): void;
}
const host = globalThis as unknown as {
    FoliaProtocolNative: PrivateBridge;
    foliaProtocolRequest(id: string, provider: string, operation: string, paramsJson: string): void;
    foliaProtocolHttpResult(id: string, responseJson: string): void;
};
const native = host.FoliaProtocolNative;
const qishuiHttp = createPlatformFetch('qishui', native);
const bodianHttp = createPlatformFetch('bodian', native);
let qishui: ReturnType<typeof createAndroidQishuiProtocol> | undefined;
let bodian: ReturnType<typeof createAndroidBodianProtocol> | undefined;
host.foliaProtocolHttpResult = (id, json) => {
    if (id.startsWith('qishui:')) qishuiHttp.complete(id, json);
    else if (id.startsWith('bodian:')) bodianHttp.complete(id, json);
};
host.foliaProtocolRequest = (id, provider, operation, paramsJson) => {
    void (async () => {
        try {
            const params = JSON.parse(paramsJson);
            const packet = provider === 'qishui'
                ? await (qishui ??= createAndroidQishuiProtocol(qishuiHttp.fetch)).request(operation as QishuiOperation, params as QishuiParams)
                : provider === 'bodian'
                    ? await (bodian ??= createAndroidBodianProtocol(bodianHttp.fetch)).request(operation as BodianOperation, params as BodianParams)
                    : { ok: false as const, error: { code: 'unsupported', message: 'Unsupported Android protocol' } };
            if (packet.ok && packet.data === undefined) packet.data = null;
            native.complete(id, JSON.stringify(packet));
        } catch {
            // 不将第三方异常的请求／凭据详情带回根页面或日志。
            native.complete(id, JSON.stringify({ ok: false, error: { code: 'unavailable', message: 'Android music protocol could not complete' } }));
        }
    })();
};
native.ready();
