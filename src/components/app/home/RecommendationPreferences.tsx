import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SlidersHorizontal } from 'lucide-react';
import { omni } from '../../../services/onlineMusic/omni';
import type { RecommendationPreference } from '../../../types/onlineMusic';
import { useOnlineProviderAccountStore } from '../../../stores/useOnlineProviderAccountStore';
import { Row, Segmented, Slider } from '../../modal/settings/kit';
import Sheet, { SheetButton } from '../../shared/Sheet';

// 探索、日推与电台共用账号上的同一份音乐偏好。只有主动打开时才读取，关闭后丢弃草稿。
type PreferencesProps = { providerId?: string; className?: string; showLabel?: boolean };
type Status = 'closed' | 'loading' | 'ready' | 'saving' | 'failed' | 'unconfirmed' | 'saveFailed' | 'saved';

/** 来源不匹配或没有登录时隐藏入口，切换账号时连同面板一起卸载。 */
export function RecommendationPreferences({ providerId, ...props }: PreferencesProps) {
    const activeId = useOnlineProviderAccountStore(state => state.activeProviderId);
    const userId = useOnlineProviderAccountStore(state => state.accounts[activeId]?.user?.id);
    if (providerId !== activeId || userId == null || !omni.canEditRecommendationPreferences(activeId)) return null;
    return <PreferencesEditor key={`${activeId}:${userId}`} providerId={activeId} accountId={String(userId)} {...props} />;
}

function PreferencesEditor({ providerId, accountId, className, showLabel }: PreferencesProps & { providerId: string; accountId: string }) {
    const { t } = useTranslation();
    const [status, setStatus] = useState<Status>('closed');
    const [items, setItems] = useState<RecommendationPreference[]>([]);
    const [draft, setDraft] = useState<Record<string, number>>({});
    const request = useRef(0);
    const title = t('home.musicPreferences.title');
    const saving = status === 'saving';
    const retry = status === 'failed' || status === 'unconfirmed' || status === 'saveFailed';
    // 保留加减按钮和方向键的每一步，提交时才把接近中点的比例归到默认值。
    const changes: Record<string, number> = {};
    for (const item of items) {
        const value = draft[item.key];
        if (value === item.value) continue;
        const snap = item.kind === 'ratio' && Math.abs(value - item.defaultValue) <= item.snapWithin;
        const score = snap ? item.defaultValue : value;
        if (score !== item.value) changes[item.key] = score;
    }

    const load = async () => {
        const mine = ++request.current;
        setItems([]);
        setStatus('loading');
        try {
            const preferences = await omni.getRecommendationPreferences();
            if (request.current !== mine) return;
            setItems(preferences);
            setDraft(Object.fromEntries(preferences.map(item => [item.key, item.value])));
            setStatus('ready');
        } catch (error) {
            if (request.current !== mine) return;
            console.warn('[RecommendationPreferences] 音乐偏好读取失败', error);
            setStatus('failed');
        }
    };
    const save = async () => {
        if (saving || retry || !Object.keys(changes).length) return;
        setStatus('saving');
        try {
            const result = await omni.saveRecommendationPreferences(providerId, accountId, changes);
            if (!result.confirmed) {
                setStatus('unconfirmed');
                return;
            }
            const saved = items.map(item => ({ ...item, value: changes[item.key] ?? item.value }));
            setItems(saved);
            setDraft(Object.fromEntries(saved.map(item => [item.key, item.value])));
            setStatus('saved');
        } catch (error) {
            console.warn('[RecommendationPreferences] 音乐偏好保存失败', error);
            setStatus('saveFailed');
        }
    };
    const change = (key: string, value: number) => {
        setDraft(previous => ({ ...previous, [key]: value }));
        setStatus('ready');
    };
    const reset = () => {
        setDraft(Object.fromEntries(items.map(item => [item.key, item.defaultValue])));
        setStatus('ready');
    };
    const close = () => {
        request.current++;
        setStatus('closed');
        setDraft({});
        setItems([]);
    };

    return <>
        <button type="button" data-car-touch-target className={className} aria-label={title} title={title} onClick={() => void load()}>
            <SlidersHorizontal size={16} />
            {showLabel && title}
        </button>
        <Sheet isOpen={status !== 'closed'} onClose={close} title={title} size="m" closeDisabled={saving}
            subtitle={t('home.musicPreferences.note')}
            footerNote={status === 'saved' ? t('home.musicPreferences.saved') : undefined}
            footer={retry ? <SheetButton onClick={() => void load()}>{t('home.musicPreferences.reload')}</SheetButton>
                : items.length > 0 ? <>
                    <SheetButton disabled={saving} onClick={reset}>{t('home.musicPreferences.reset')}</SheetButton>
                    <SheetButton variant="primary" disabled={saving || !Object.keys(changes).length} onClick={() => void save()}>
                        {saving ? t('home.musicPreferences.saving') : t('home.musicPreferences.save')}
                    </SheetButton>
                </> : undefined}>
            {status === 'loading' ? <p role="status">{t('home.loading')}</p>
                : retry ? <p role="alert">{t(`home.musicPreferences.${status}`)}</p>
                    : !items.length ? <p>{t('home.musicPreferences.empty')}</p> : items.map(item => (
                        <Row key={item.key} label={item.label} disabled={saving}>
                            {item.kind === 'choice'
                                ? <Segmented value={String(draft[item.key])} disabled={saving}
                                    options={item.options.map(option => ({ label: option.label, value: String(option.value) }))}
                                    onChange={value => change(item.key, Number(value))} />
                                : <Slider min={item.min} max={item.max} value={draft[item.key]} disabled={saving}
                                    format={value => `${value}%`} marks={[{ value: item.defaultValue }]}
                                    onChange={value => change(item.key, value)} />}
                        </Row>
                    ))}
        </Sheet>
    </>;
}
