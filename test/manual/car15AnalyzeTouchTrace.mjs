import fs from 'node:fs';

// 读取 car15 独立 trace，按主线程事件与 CPU 采样归因；嵌套事件耗时不相加。
const reportPath = process.argv[2] ?? 'release/qa/car15/touch-controlled.json';
const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
const selectedNames = ['RunTask', 'FunctionCall', 'EventDispatch', 'FireAnimationFrame', 'UpdateLayoutTree', 'RecalculateStyles', 'Layout', 'PrePaint', 'Paint', 'RasterTask', 'UpdateLayer', 'Commit', 'CompositeLayers'];
const summary = { conditions: report.conditions, diagnostics: report.diagnostics, groups: [], traces: [] };
const median = values => { values.sort((a, b) => a - b); const middle = Math.floor(values.length / 2); return values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2; };
const groups = new Map();
const readMotion = run => {
    if (run.reading.motion) return run.reading.motion;
    const positions = run.reading.transforms.map(({ transform }) => ({ x: Number(/translateX\((-?[\d.]+)px\)/.exec(transform)?.[1] ?? 0), y: Number(/translateY\((-?[\d.]+)px\)/.exec(transform)?.[1] ?? 0) }));
    return { xSpan: Math.max(...positions.map(point => point.x)) - Math.min(...positions.map(point => point.x)), ySpan: Math.max(...positions.map(point => point.y)) - Math.min(...positions.map(point => point.y)) };
};
const readReact = run => {
    const commits = run.reading.reactCommits;
    if (!commits) return null;
    const cardStyles = run.reading.cardStyles ?? [];
    const scales = cardStyles.map(entry => Number(/scale\(([\d.]+)\)/.exec(entry.transform)?.[1] ?? 1));
    const opacity = cardStyles.map(entry => Number(entry.opacity));
    return { commits: commits.length, actualDurationMs: commits.reduce((sum, commit) => sum + commit.actualDuration, 0), maxActualDurationMs: Math.max(0, ...commits.map(commit => commit.actualDuration)), commitTimes: commits.map(commit => ({ commitTime: commit.commitTime, startTime: commit.startTime, sinceFirstCommitMs: commit.commitTime - commits[0].commitTime, actualDuration: commit.actualDuration, phase: commit.phase })), cardSamples: cardStyles.length, cardScaleRange: [Math.min(...scales), Math.max(...scales)], cardOpacityRange: [Math.min(...opacity), Math.max(...opacity)], uniqueCardTransforms: new Set(cardStyles.map(entry => entry.transform)).size, uniqueCardOpacities: new Set(cardStyles.map(entry => entry.opacity)).size, buttonOpacityValues: [...new Set(cardStyles.map(entry => entry.playOpacity))], buttonScaleValues: [...new Set(cardStyles.map(entry => entry.playScale))] };
};
for (const run of report.runs.filter(run => !run.tracing)) {
    const key = `${run.stage}/${run.variant}/${run.kind}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(run);
}
for (const [key, runs] of groups) {
    const fields = ['TaskDurationMs', 'ScriptDurationMs', 'RecalcStyleDurationMs', 'LayoutDurationMs', 'nativeFrames', 'nativeRafIntervalP95', 'canvasChanges'];
    summary.groups.push({ key, samples: runs.length, ...Object.fromEntries(fields.map(field => [field, median(runs.map(run => run[field]))])), sentMoves: runs.map(run => run.input.sentTouchMoves), receivedMoves: runs.map(run => run.received.touchmove), dispatchElapsedMs: runs.map(run => run.input.dispatchElapsedMs), motion: runs.map(readMotion), react: runs.map(readReact), buttonVariableWrites: runs.map(run => run.buttonVariableWrites ?? null), allTrusted: runs.every(run => run.allTrusted) });
}
for (const run of report.runs.filter(run => run.trace)) {
    const trace = JSON.parse(fs.readFileSync(run.trace.path, 'utf8'));
    const threadNames = new Map(trace.traceEvents.filter(event => event.ph === 'M' && event.name === 'thread_name').map(event => [`${event.pid}:${event.tid}`, event.args.name]));
    const durations = new Map();
    const nodes = new Map();
    const selfSamples = new Map();
    const selfTimeUs = new Map();
    const callbacks = new Map();
    const reactEvents = new Map();
    for (const event of trace.traceEvents) {
        if (event.name === 'FunctionCall') {
            const data = event.args?.data ?? {};
            const key = `${data.functionName || '(anonymous)'}:${data.url ?? data.scriptName ?? ''}:${data.lineNumber ?? ''}`;
            const callback = callbacks.get(key) ?? { key, count: 0, inclusiveMs: 0 };
            callback.count++;
            callback.inclusiveMs += (event.dur ?? 0) / 1000;
            callbacks.set(key, callback);
        }
        if (event.cat?.includes('user_timing') && /react|render|commit|update|mount/i.test(event.name)) reactEvents.set(event.name, (reactEvents.get(event.name) ?? 0) + 1);
        if (event.dur && selectedNames.includes(event.name)) {
            const thread = threadNames.get(`${event.pid}:${event.tid}`) ?? `${event.pid}:${event.tid}`;
            const key = `${thread}/${event.name}`;
            if (!durations.has(key)) durations.set(key, { event: event.name, thread, count: 0, inclusiveMs: 0, maxMs: 0 });
            const entry = durations.get(key);
            entry.count++;
            entry.inclusiveMs += event.dur / 1000;
            entry.maxMs = Math.max(entry.maxMs, event.dur / 1000);
        }
        const data = event.name === 'ProfileChunk' ? event.args?.data : null;
        if (!data) continue;
        const profileKey = `${event.pid}:${event.tid}:${event.id}`;
        for (const node of data.cpuProfile?.nodes ?? []) nodes.set(`${profileKey}:${node.id}`, node);
        for (let index = 0; index < (data.cpuProfile?.samples ?? []).length; index++) {
            const key = `${profileKey}:${data.cpuProfile.samples[index]}`;
            selfSamples.set(key, (selfSamples.get(key) ?? 0) + 1);
            selfTimeUs.set(key, (selfTimeUs.get(key) ?? 0) + (data.timeDeltas?.[index] ?? 0));
        }
    }
    const hotFunctions = [...selfSamples.entries()].map(([key, count]) => ({ key, count, sampledMs: (selfTimeUs.get(key) ?? 0) / 1000, frame: nodes.get(key)?.callFrame })).sort((a, b) => b.sampledMs - a.sampledMs).slice(0, 30);
    const jsxStacks = hotFunctions.filter(entry => /jsx|createElement/.test(entry.frame?.functionName ?? '')).slice(0, 8).map(entry => {
        const prefix = entry.key.slice(0, entry.key.lastIndexOf(':') + 1);
        const stack = [];
        let node = nodes.get(entry.key);
        for (let depth = 0; node && depth < 20; depth++) { stack.push(node.callFrame); node = nodes.get(`${prefix}${node.parent}`); }
        return { count: entry.count, sampledMs: entry.sampledMs, stack };
    });
    summary.traces.push({ stage: run.stage, variant: run.variant, kind: run.kind, path: run.trace.path, durations: [...durations.values()].sort((a, b) => b.inclusiveMs - a.inclusiveMs), hotFunctions, jsxStacks, callbacks: [...callbacks.values()].sort((a, b) => b.inclusiveMs - a.inclusiveMs).slice(0, 20), reactEvents: Object.fromEntries(reactEvents), note: 'trace含CPU profiler额外开销；定量比较以非trace样本为准。Raster各线程可能并行。CPU sampledMs只是采样归因，非精准函数耗时。' });
}
const output = reportPath.replace(/\.json$/, '-summary.json');
fs.writeFileSync(output, JSON.stringify(summary, null, 2));
console.log(JSON.stringify({ output, groups: summary.groups, traces: summary.traces.map(trace => ({ stage: trace.stage, variant: trace.variant, kind: trace.kind, durations: trace.durations.filter(entry => ['Paint', 'RasterTask', 'UpdateLayoutTree', 'Layout'].includes(entry.event)), hotFunctions: trace.hotFunctions.slice(0, 8) })) }, null, 2));
