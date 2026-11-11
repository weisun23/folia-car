// src/components/visualizer/machi/engine/beatFx.ts
// 町景固定节奏的灯光纯函数：霓虹分三组交替亮起，大屏每两拍缓缓亮一处。
// 车机不加载整曲拍点或分离音轨，连续变化只写复用的 frame 数据。

/** 霓虹分几组轮流。 */
export const MACHI_NEON_GROUPS = 3;

/** 一帧里三个效果交给场景、地面、歌词屏的量；常态见 createMachiBeatFrame。 */
export interface MachiBeatFrame {
    /** 每组霓虹的亮度倍数（1 是常态）；场景按招牌分组取（machiNeonGroup / machiLightboxGroup）。 */
    neonGroups: Float32Array;
    /** 三组霓虹的平均倍数：照到四周的霓虹光、雾里的霓虹灯晕这类分不开组的。 */
    neon: number;
    /** 店里的灯、亮窗（连同它们投在地上的光斑）的亮度倍数（1 是常态）。 */
    warm: number;
    /** bloom 强度的倍数（1 是常态）。 */
    bloom: number;
    /** 地面干时地上的光斑多亮的量（0 是常态；城寨的环境光跟着光斑走，也一起跳）。 */
    thump: number;
    /** 歌词屏上几处亮起的位置（0..1，屏幕左到右）与亮度（0 是没有）。 */
    swellAt: Float32Array;
    swellAmp: Float32Array;
}

/** 调好的样子（各效果强度 1 时）。 */
export const MACHI_BEAT = {
    /**
     * 霓虹随拍：每组亮起多久、暗下多久（秒）、亮起时涨多少、别的组跟着暗多少（按与平均的差）；小节第一拍再乘 downbeat。
     */
    neon: { attack: 0.4, fall: 1.5, lift: 0.2, contrast: 0.2, downbeat: 1.2 },
    /** 灯箱跟霓虹那一路的几成。 */
    lightbox: 0.3,
    /** 店里的灯：小节第一拍亮起多久、暗下多久、涨多少。 */
    warm: { attack: 0.6, fall: 2.2, lift: 0.08 },
    /** bloom 跟三组平均涨多少。 */
    bloom: 0.1,
    /**
     * 鼓点涟漪：环走多快（米 / 秒）、活多久（秒）、最多几圈；弱于 floor 的底鼓不算，两圈至少隔 gap 秒（max 圈正好排满 life，
     * 底鼓再密也没有哪圈没走完就被挤掉）。路面湿度在 wet 两个值之间时，环渐渐出来、光斑的一跳渐渐退掉（地面着色器用同一对值）。
     */
    ripple: { speed: 6.5, life: 1.3, max: 4, floor: 0.3, gap: 0.33, thump: 0.55, thumpDecay: 0.14, wet: [0.1, 0.6] },
    /**
     * 大屏闪拍：每处亮起多久、暗下多久（秒）；弱于 floor 的军鼓不算，两处至少隔 gap 秒（max 处正好排满 attack + fall）。
     */
    screen: { attack: 0.25, fall: 1.15, max: 4, floor: 0.4, gap: 0.35 },
    /**
     * 没开智能动感模式时的固定节拍：一拍多久（秒）、一小节几拍；霓虹、大屏按多大的强度跟（大屏的每一处相当于这么响的军鼓）。
     * 大屏落在每小节的第二、四拍（像军鼓的反拍）。
     */
    steady: { period: 0.75, beatsPerBar: 4, neon: 0.8, screen: 0.6 },
} as const;

export const createMachiBeatFrame = (): MachiBeatFrame => ({
    neonGroups: new Float32Array(MACHI_NEON_GROUPS).fill(1),
    neon: 1,
    warm: 1,
    bloom: 1,
    thump: 0,
    swellAt: new Float32Array(MACHI_BEAT.screen.max).fill(0.5),
    swellAmp: new Float32Array(MACHI_BEAT.screen.max),
});

/** 改回常态（就地，每帧复用）。 */
export const resetMachiBeatFrame = (out: MachiBeatFrame) => {
    out.neonGroups.fill(1);
    out.neon = 1;
    out.warm = 1;
    out.bloom = 1;
    out.thump = 0;
    out.swellAt.fill(0.5);
    out.swellAmp.fill(0);
    return out;
};

/** 第 group 组招牌霓虹的亮度倍数。 */
export const machiNeonGroup = (beat: MachiBeatFrame, group: number) => beat.neonGroups[group % MACHI_NEON_GROUPS]!;

/** 第 group 组近白的招牌灯箱（店招、价格立柱）：霓虹那一路的一小份。 */
export const machiLightboxGroup = (beat: MachiBeatFrame, group: number) => 1 + MACHI_BEAT.lightbox * (machiNeonGroup(beat, group) - 1);

/** 慢慢亮起、再慢慢暗下的一下（0..1）：前 attack 秒升上去，后 fall 秒落回来，两头都是缓的。 */
export const machiSwell = (age: number, attack: number, fall: number) => {
    if (age < 0 || age >= attack + fall) return 0;
    if (age < attack) {
        const u = age / attack;
        return u * u * (3 - 2 * u);
    }
    const u = (age - attack) / fall;
    return 1 - u * u * (3 - 2 * u);
};

/** 路面有多湿就有多少涟漪（0..1，与地面着色器里的 smoothstep 一样）；剩下的给光斑的一跳。 */
export const machiRippleWetness = (wetness: number) => {
    const [from, to] = MACHI_BEAT.ripple.wet;
    const t = Math.min(1, Math.max(0, (wetness - from) / (to - from)));
    return t * t * (3 - 2 * t);
};

/** 每组这一刻有多亮（0..），每帧复用。 */
const groupSwells = new Float32Array(MACHI_NEON_GROUPS);

/** 霓虹那一路的寿命：一拍的余光与小节第一拍的暖光取长的那个。 */
const neonLife = () => Math.max(MACHI_BEAT.neon.attack + MACHI_BEAT.neon.fall, MACHI_BEAT.warm.attack + MACHI_BEAT.warm.fall);

/**
 * 把一拍叠进 groupSwells：第 index 拍轮到 index % 组数 那组，过了 age 秒；返回这拍给店里暖灯的量（不是小节第一拍为 0）。
 * 一组被同一组前一拍的余光与这一拍叠着时取亮的那个。
 */
const addNeonBeat = (index: number, age: number, gain: number, tone: { low: number; mid: number; high: number } | undefined, downbeat: boolean) => {
    const { neon, warm } = MACHI_BEAT;
    const neonTone = tone ? Math.max(0, 0.4 + 0.9 * (tone.mid + tone.high)) : 1;
    const group = index % MACHI_NEON_GROUPS;
    const swell = gain * neonTone * (downbeat ? neon.downbeat : 1) * machiSwell(age, neon.attack, neon.fall);
    groupSwells[group] = Math.max(groupSwells[group]!, swell);
    if (!downbeat) return 0;
    const warmTone = tone ? Math.max(0, 0.4 + 1.8 * tone.low) : 1;
    return gain * warmTone * machiSwell(age, warm.attack, warm.fall);
};

/**
 * 按 groupSwells 与暖灯的量写出这一帧：每组的倍数 = 1 + 强度 ×（lift × 这组 + contrast ×（这组 − 三组平均）），
 * 三组一样亮时 contrast 那项为零，所以只是轮流，不会整体变暗。
 */
const writeNeonFrame = (strength: number, bar: number, out: MachiBeatFrame) => {
    const { neon, warm } = MACHI_BEAT;
    let mean = 0;
    for (let group = 0; group < MACHI_NEON_GROUPS; group += 1) mean += groupSwells[group]!;
    mean /= MACHI_NEON_GROUPS;
    for (let group = 0; group < MACHI_NEON_GROUPS; group += 1) {
        const swell = groupSwells[group]!;
        out.neonGroups[group] = Math.max(0, 1 + strength * (neon.lift * swell + neon.contrast * (swell - mean)));
    }
    out.neon = 1 + strength * neon.lift * mean;
    out.warm = 1 + strength * warm.lift * bar;
    out.bloom = 1 + strength * MACHI_BEAT.bloom * mean;
    return out;
};

const resetNeon = (out: MachiBeatFrame) => {
    out.neonGroups.fill(1);
    out.neon = 1;
    out.warm = 1;
    out.bloom = 1;
};

/**
 * 没开智能动感模式时的霓虹随拍：第 k 拍在 k × period 秒，每 beatsPerBar 拍一个小节第一拍，别的与 resolveMachiNeonPulse 一样。
 * time 用氛围时钟（连续走、暂停时停），strength 再乘 MACHI_BEAT.steady.neon。
 */
export const resolveMachiSteadyNeonPulse = (time: number, strength: number, out: MachiBeatFrame) => {
    resetNeon(out);
    if (strength <= 0 || time < 0) return out;
    const { period, beatsPerBar, neon: scale } = MACHI_BEAT.steady;
    const life = neonLife();
    groupSwells.fill(0);
    let bar = 0;
    for (let index = Math.floor(time / period); index >= 0; index -= 1) {
        const age = time - index * period;
        if (age >= life) break;
        bar = Math.max(bar, addNeonBeat(index, age, 1, undefined, index % beatsPerBar === 0));
    }
    return writeNeonFrame(strength * scale, bar, out);
};

/** 第 index 下在屏上的位置（0..1）：黄金分割步进，先后几下左右错开。 */
const machiSwellPlace = (index: number) => 0.15 + 0.7 * ((index * 0.618034) % 1);

/**
 * 没开智能动感模式时的大屏闪拍：每小节第二、四拍（第 k 处在 (2k + 1) × period 秒）亮一处，每处相当于
 * MACHI_BEAT.steady.screen 那么响的军鼓；位置按 k 取，与 resolveMachiScreenFlash 一样错开。
 */
export const resolveMachiSteadyScreenFlash = (time: number, strength: number, out: MachiBeatFrame) => {
    out.swellAt.fill(0.5);
    out.swellAmp.fill(0);
    if (strength <= 0) return out;
    const { attack, fall, max } = MACHI_BEAT.screen;
    const { period, screen: scale } = MACHI_BEAT.steady;
    const every = period * 2;
    let slot = 0;
    for (let index = Math.floor((time - period) / every); index >= 0 && slot < max; index -= 1) {
        const age = time - (index * every + period);
        if (age >= attack + fall) break;
        out.swellAt[slot] = machiSwellPlace(index);
        out.swellAmp[slot] = strength * scale * machiSwell(age, attack, fall);
        slot += 1;
    }
    return out;
};
