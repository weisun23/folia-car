import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, ExternalLink, PackageCheck, RefreshCw } from 'lucide-react';
import { Button, Row, type SettingsOptionDef } from '../components/modal/settings/kit';
import { formatByteSize } from '../utils/formatByteSize';
import { openOutsideLink } from '../utils/system/outsideLink';
import { FoliaCar, type CarUpdatePackage } from './nativeBridge';

// 更新只由设置页点击触发。车机版本目前标记为预发布，不能使用 GitHub 的 releases/latest。
const REPOSITORY = 'weisun23/folia-car';
const RELEASES = `https://github.com/${REPOSITORY}/releases`;
const VERSION = /^v\d{1,6}\.\d{1,6}\.\d{1,6}-car\.([1-9]\d{0,8})$/;
type Release = { tag_name?: string; name?: string; draft?: boolean; prerelease?: boolean; assets?: unknown[] };
type Update = { file: CarUpdatePackage; title: string; prerelease: boolean };

/** 版本序号与 Android versionCode 对齐，忽略桌面版和草稿；最新包不完整时提示重试。 */
export function selectCarUpdate(data: unknown, installed: number): Update | null {
    if (!Array.isArray(data) || !Number.isSafeInteger(installed) || installed <= 0) throw new Error('Invalid release response');
    let latest: Release | undefined;
    let code = 0;
    for (const item of data as Release[]) {
        if (item?.draft !== false || typeof item.tag_name !== 'string') continue;
        const next = Number(VERSION.exec(item.tag_name)?.[1]);
        if (next > code) {
            latest = item;
            code = next;
        }
    }
    if (!latest?.tag_name) throw new Error('Missing car release');
    if (code <= installed) return null;
    const version = latest.tag_name.slice(1);
    const name = `Folia-Car-${version}-debug.apk`;
    const asset = latest.assets?.find((entry): entry is Record<string, unknown> =>
        typeof entry === 'object' && entry !== null && 'name' in entry && entry.name === name);
    const size = asset?.size;
    const digest = asset?.digest;
    if (asset?.state !== 'uploaded' || asset.browser_download_url !== `${RELEASES}/download/v${version}/${name}`
        || typeof size !== 'number' || !Number.isSafeInteger(size) || size <= 0 || size > 128 * 1024 * 1024
        || typeof digest !== 'string' || !/^sha256:[a-f0-9]{64}$/.test(digest)) throw new Error('Invalid car package');
    const title = typeof latest.name === 'string' ? latest.name.split(' · ').pop()!.slice(0, 100) : '';
    return { file: { version, size, sha256: digest.slice(7) }, title, prerelease: latest.prerelease === true };
}

type Props = { option: SettingsOptionDef; versionName?: string; versionCode?: number };
type Step = 'check' | 'download' | 'install';

/** 检查、下载和申请安装分别由用户确认。离开页面后不自动打开安装器。 */
const CarUpdateRow: React.FC<Props> = ({ option, versionName, versionCode }) => {
    const { t } = useTranslation();
    const [update, setUpdate] = useState<Update | null>(null);
    const [step, setStep] = useState<Step>('check');
    const [busy, setBusy] = useState(false);
    const [progress, setProgress] = useState(0);
    const [status, setStatus] = useState('');
    const running = useRef<AbortController | null>(null);
    useEffect(() => () => running.current?.abort(), []);
    const installed = versionCode ?? Number(VERSION.exec(`v${versionName}`)?.[1]);
    const run = async () => {
        if (running.current) return;
        const controller = new AbortController();
        running.current = controller;
        setBusy(true);
        setStatus('');
        console.info('[CarUpdate] 用户请求更新操作', { step, installed });
        try {
            if (step === 'check') {
                const timeout = setTimeout(() => controller.abort(), 15000);
                try {
                    const response = await fetch(`https://api.github.com/repos/${REPOSITORY}/releases?per_page=30`, {
                        signal: controller.signal, credentials: 'omit', cache: 'no-store', redirect: 'error',
                    });
                    if (!response.ok) {
                        setStatus(response.status === 403 || response.status === 429 ? 'updateLimited' : 'updateError');
                        console.warn('[CarUpdate] 版本查询失败', { status: response.status });
                        return;
                    }
                    const result = selectCarUpdate(await response.json(), installed);
                    setUpdate(result);
                    if (result) setStep('download');
                    else setStatus('updateLatest');
                    console.info('[CarUpdate] 版本查询完成', { installed, newer: result?.file.version });
                } finally { clearTimeout(timeout); }
            } else if (update && step === 'download') {
                setProgress(0);
                const listener = await FoliaCar.addListener('carUpdateProgress', event => {
                    if (event.version === update.file.version) setProgress(event.percent);
                });
                try {
                    if (controller.signal.aborted) return;
                    await FoliaCar.downloadCarUpdate(update.file);
                    setStep('install');
                    setStatus('updateVerified');
                } finally { await listener.remove(); }
            } else if (update) {
                const { permissionRequired } = await FoliaCar.installCarUpdate(update.file);
                setStatus(permissionRequired ? 'updatePermission' : 'updateInstaller');
            }
        } catch (error) {
            const code = (error as { code?: string })?.code;
            console.warn('[CarUpdate] 更新操作未完成', { step, code });
            if (code === 'UPDATE_INVALID' || code === 'UPDATE_MISSING') {
                setUpdate(null);
                setStep('check');
                setStatus('updateInvalid');
            } else if (code === 'UPDATE_INSTALL') setStatus('updateBlocked');
            else setStatus(step === 'download' ? 'updateDownloadError' : 'updateError');
        } finally {
            running.current = null;
            setBusy(false);
        }
    };
    const action = step === 'check' ? 'updateCheck' : step === 'download' ? 'updateDownload' : 'updateInstall';
    const current = versionName && versionName !== 'unknown' ? versionName : t('car.unavailable');
    const link = update ? `${RELEASES}/tag/v${update.file.version}` : RELEASES;

    return (
        <Row option={option} hint={t('car.updateCurrent', { version: current })} below={(status || update || busy) && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm leading-6 text-[color:var(--st-t2)]">
                <div className="min-w-0 flex-[1_1_200px] break-words" role="status">
                    {update && <>
                        <div className="font-semibold text-[color:var(--st-t1)]">
                            {update.file.version} · {formatByteSize(update.file.size)} {update.prerelease && t('car.updatePreview')}
                        </div>
                        <div>{update.title}</div>
                    </>}
                    {busy ? (step === 'download' ? t('car.updateProgress', { percent: progress }) : t('car.updateWorking'))
                        : status && t(`car.${status}`)}
                </div>
                {!busy && <Button icon={ExternalLink} variant="quiet" onClick={() => void openOutsideLink(link)}>
                    {t('car.updatePage')}
                </Button>}
            </div>
        )}>
            <Button icon={step === 'check' ? RefreshCw : step === 'download' ? Download : PackageCheck}
                disabled={busy || !Number.isSafeInteger(installed)} variant={step === 'check' ? undefined : 'primary'} onClick={() => void run()}>
                {t(`car.${action}`)}
            </Button>
        </Row>
    );
};

export default CarUpdateRow;
