// 普通播放的实时响度计量，保留原 BS.1770 算法，不加载分析模型。

export const SILENCE_DB = -90;
export const LUFS_OFFSET_DB = -0.691;

/** The same filter, running: each call takes the next sample and gives the weighted one. */
export const kWeightStep = (sampleRate: number): ((x: number) => number) => {
    // Stage 1: the head/torso shelf.
    const shelfHz = 1681.974450955533;
    const shelfGainDb = 3.999843853973347;
    const shelfQ = 0.7071752369554196;
    const k1 = Math.tan((Math.PI * shelfHz) / sampleRate);
    const vh = 10 ** (shelfGainDb / 20);
    const vb = vh ** 0.4996667741545416;
    const d0 = 1 + k1 / shelfQ + k1 * k1;
    const b = [
        (vh + (vb * k1) / shelfQ + k1 * k1) / d0,
        (2 * (k1 * k1 - vh)) / d0,
        (vh - (vb * k1) / shelfQ + k1 * k1) / d0,
    ];
    const a = [(2 * (k1 * k1 - 1)) / d0, (1 - k1 / shelfQ + k1 * k1) / d0];

    // Stage 2: the RLB high-pass.
    const hpHz = 38.13547087602444;
    const hpQ = 0.5003270373238773;
    const k2 = Math.tan((Math.PI * hpHz) / sampleRate);
    const d1 = 1 + k2 / hpQ + k2 * k2;
    const c = [(2 * (k2 * k2 - 1)) / d1, (1 - k2 / hpQ + k2 * k2) / d1];

    let x1 = 0; let x2 = 0; let y1 = 0; let y2 = 0;
    let p1 = 0; let p2 = 0; let q1 = 0; let q2 = 0;
    return (x) => {
        const y = b[0] * x + b[1] * x1 + b[2] * x2 - a[0] * y1 - a[1] * y2;
        x2 = x1; x1 = x; y2 = y1; y1 = y;
        // b coefficients of the high-pass are exactly 1, -2, 1.
        const z = y - 2 * p1 + p2 - c[0] * q1 - c[1] * q2;
        p2 = p1; p1 = y; q2 = q1; q1 = z;
        return z;
    };
};

export const ABSOLUTE_GATE_LUFS = -70;
const RELATIVE_GATE_LU = 10;

export const gatedLoudness = (steps: readonly number[]): number => {
    const blocks: number[] = [];
    for (let index = 3; index < steps.length; index += 1) {
        blocks.push((steps[index - 3] + steps[index - 2] + steps[index - 1] + steps[index]) / 4);
    }
    const lufs = (blockPower: number) => LUFS_OFFSET_DB + 10 * Math.log10(blockPower);
    const meanAbove = (gate: number) => {
        let sum = 0;
        let count = 0;
        for (const block of blocks) {
            if (block > 0 && lufs(block) > gate) {
                sum += block;
                count += 1;
            }
        }
        return count ? sum / count : 0;
    };
    const audible = meanAbove(ABSOLUTE_GATE_LUFS);
    if (!(audible > 0)) return SILENCE_DB;
    // The relative gate adds to the absolute one: on a very quiet track it would sit under -70 LUFS.
    return lufs(meanAbove(Math.max(ABSOLUTE_GATE_LUFS, lufs(audible) - RELATIVE_GATE_LU)));
};

