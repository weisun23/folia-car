import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Gauge } from 'lucide-react';
import { Button, Row, Segmented, type SettingsOptionDef } from '../components/modal/settings/kit';
import VisualizerErrorBoundary from '../components/visualizer/VisualizerErrorBoundary';
import { setStatusMessage } from '../stores/useStatusMessageStore';
import { applyCarPerformancePreset, CAR_PERFORMANCE_PRESETS, type CarPerformancePreset, type CarPerformanceReport } from './carPerformance';

// 设置页和命令面板只提供入口，用户开始检测后才加载画布与示例歌词。
const CarPerformanceSample = React.lazy(() => import('./CarPerformanceSample'));

/** 预设可手动选择，检测只给出建议，点击应用前不改变任何播放参数。 */
const CarPerformanceCheck: React.FC<{ option: SettingsOptionDef }> = ({ option }) => {
    const { t } = useTranslation();
    const [result, setResult] = useState<CarPerformanceReport | 'running' | 'incomplete' | null>(null);
    const [selected, setSelected] = useState<CarPerformancePreset>();
    const preview = useRef<HTMLDivElement>(null);
    const active = useRef(false);
    const running = result === 'running';
    const finish = useCallback((report: CarPerformanceReport | null) => {
        if (!active.current) return;
        active.current = false;
        setResult(report ?? 'incomplete');
        if (report) {
            setSelected(report.recommended);
            console.info('[CarPerformance] 歌词预览检测完成', report);
        } else {
            console.warn('[CarPerformance] 可见歌词绘制样本不足，未推荐档位');
        }
    }, []);

    useEffect(() => {
        if (!running) return;
        active.current = true;
        const stop = () => finish(null);
        const checkVisibility = () => { if (document.hidden) stop(); };
        const target = preview.current;
        target?.scrollIntoView?.({ block: 'nearest' });
        const observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(entries => {
            if (entries.some(entry => !entry.isIntersecting)) stop();
        });
        if (target) observer?.observe(target);
        // 画布不可用、模块加载失败或没有足够帧时也要退出，不能让检测一直占用设置页。
        const timer = window.setTimeout(stop, 9000);
        document.addEventListener('visibilitychange', checkVisibility);
        window.addEventListener('pagehide', stop);
        checkVisibility();
        return () => {
            active.current = false;
            observer?.disconnect();
            window.clearTimeout(timer);
            document.removeEventListener('visibilitychange', checkVisibility);
            window.removeEventListener('pagehide', stop);
        };
    }, [running, finish]);

    const toggleCheck = () => {
        console.info('[CarPerformance] 设备性能检测', { action: running ? 'cancel' : 'start' });
        if (running) active.current = false;
        setResult(running ? null : 'running');
    };
    const apply = () => {
        if (!selected || running) return;
        try {
            applyCarPerformancePreset(selected);
            setStatusMessage({ type: 'info', text: t('car.perfApplied', { preset: t(selected.label) }) });
        } catch (error) {
            console.error('[CarPerformance] 性能档位保存失败', error);
            setStatusMessage({ type: 'error', text: t('car.perfSaveError') });
        }
    };

    const details = running ? (
        <div ref={preview} className="relative h-[32vh] min-h-36 max-h-72 overflow-hidden rounded-lg bg-[var(--st-fill)]">
            <VisualizerErrorBoundary mode="car-performance" fallback={<span role="alert">{t('car.perfIncomplete')}</span>}>
                <React.Suspense fallback={null}><CarPerformanceSample onFinish={finish} /></React.Suspense>
            </VisualizerErrorBoundary>
        </div>
    ) : (
        <div className="flex flex-col gap-2 text-xs leading-5 text-[color:var(--st-t2)]">
            {result === 'incomplete' ? <span role="alert">{t('car.perfIncomplete')}</span> : result && (
                <span role="status" className="text-sm font-medium text-[color:var(--st-t1)]">
                    {t('car.perfResult', { fps: result.fps.toFixed(1), p95: result.p95Ms.toFixed(1), preset: t(result.recommended.label) })}
                </span>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
                <Segmented
                    value={selected?.value ?? ''}
                    options={CAR_PERFORMANCE_PRESETS.map(preset => ({ value: preset.value, label: t(preset.label) }))}
                    onChange={value => setSelected(CAR_PERFORMANCE_PRESETS.find(preset => preset.value === value))}
                />
                <Button variant="primary" disabled={!selected} onClick={apply}>{t('car.perfApply')}</Button>
            </div>
            {selected && (
                <div aria-live="polite">
                    <p>{t('car.perfSettings', {
                        fps: selected.frameRate, covers: selected.covers, scale: selected.scale, tiers: t(selected.pool),
                    })}</p>
                    <p>{t('car.perfScope')}</p>
                </div>
            )}
        </div>
    );
    return (
        <Row option={option} hint={t(running ? 'car.perfRunning' : 'car.perfHint')} below={details}>
            <Button icon={running ? undefined : Gauge} onClick={toggleCheck}>{t(running ? 'ui.cancel' : 'car.perfStart')}</Button>
        </Row>
    );
};

export default CarPerformanceCheck;
