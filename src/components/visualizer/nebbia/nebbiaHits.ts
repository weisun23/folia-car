import { clamp, MASK_SCALE, smooth } from './nebbiaConstants';
import type { NebbiaGlassMotion } from './nebbiaDrops';
import type { NebbiaSegments } from './nebbiaSegments';
import { lineRect, type LaidLine } from './nebbiaScene';
import { createVisualizerRng, mixVisualizerSeed } from '../visualizerSeedHash';

// src/components/visualizer/nebbia/nebbiaHits.ts
// 雨点打在玻璃上，跟人声走：
// - 小雨点：每 20 毫秒一格，按这一格的人声能量以泊松速率 0.15–7 个/秒落下；每格的随机数只由歌和格号决定，
//   同一时刻同一首歌落在同一处。
// - 大雨点：每个吐字砸一颗，溅出一圈小水珠，躲开正在唱的那句。整首一次排好。
// 落定前先被拍扁一下；大雨点砸开一个不规则的小清点，0.4 秒后用 0.3 × 起雾时间回雾。
//
// 车机只读取播放器现有的人声频段，不加载分离模型或包络数据。

export interface Hit { t: number; x: number; y: number; R: number; big: boolean; sat: [number, number, number][] | null; seed: number }

/** 频段雨点以 20 毫秒为确定性时间格。 */
const BUCKET = 0.02;

/** 人声频段的自适应归一：峰值慢慢回落、底慢慢抬升，大约对应原型的「±1.5 秒内的人声范围」。 */
export class VocalEnergy {
    private floor = 0;
    private peak = 1;
    value = 0;

    update(raw: number, dt: number) {
        const k = 1 - Math.exp(-dt / 3);
        this.peak = Math.max(raw, this.peak + (raw - this.peak) * k * 0.5);
        this.floor = Math.min(raw, this.floor + (raw - this.floor) * k * 0.3);
        this.value = clamp((raw - this.floor) / Math.max(this.peak - this.floor, 8)) ** 1.2;
        return this.value;
    }
}

export class NebbiaHits {
    private big: Hit[] = [];
    private small: Hit[] = [];
    private lastBucket = -1;
    constructor(private seed: number) {}

    /**
     * 排好整首的大雨点，W、H 是 CSS 像素，大小按 1 倍排、画的时候再乘（`draw` 的 size），拖强度滑杆不用重排。
     * 大雨点砸在词开唱处，小雨点使用播放器已有频段能量。
     */
    buildBig(laid: LaidLine[], words: number[][][], W: number, H: number) {
        this.big = [];
        this.small = [];
        this.lastBucket = -1;
        const rnd = createVisualizerRng(mixVisualizerSeed(this.seed, 911));
        const k = Math.min(W, H) / 720;
        const add = (t: number, line: LaidLine | null) => {
            const rect = line ? lineRect(line) : null;
            let x = 0, y = 0;
            for (let tries = 0; tries < 8; tries += 1) {
                x = W * (0.03 + 0.94 * rnd()); y = H * (0.03 + 0.94 * rnd());
                if (!rect || x < rect.x0 - 20 || x > rect.x1 + 20 || y < rect.y0 - 20 || y > rect.y1 + 20) break;
            }
            const R = (7 + rnd() * 6) * k;
            const sat = Array.from({ length: 4 + Math.floor(rnd() * 5) }, (): [number, number, number] => {
                const a = rnd() * 6.28, d = R * (1.5 + rnd() * 1.4);
                return [Math.cos(a) * d, Math.sin(a) * d * 0.85 + R * 0.2, (1 + rnd() * 1.6) * k];
            });
            this.big.push({ t, x, y, R, big: true, sat, seed: rnd() * 100 });
        };
        // 大雨点按词开唱处安排，播放器频段控制小雨点密度。
        laid.forEach((line, li) => {
            for (const w of words[li] ?? []) if (rnd() < 0.6) add(line.chars[w[0]].t, line);
        });
        this.big.sort((a, b) => a.t - b.t);
    }

    /**
     * 补上新到的格子里的小雨点；拖进度时只补最近 life 秒，密度取当前播放器频段的 energy。
     */
    advance(T: number, energy: number, density: number, life: number, W: number, H: number) {
        const bucket = Math.floor(T / BUCKET);
        if (bucket < this.lastBucket || bucket - this.lastBucket > life / BUCKET) {
            this.small = [];
            this.lastBucket = bucket - Math.ceil(life / BUCKET);
        }
        if (density > 0) {
            const k = Math.min(W, H) / 720;
            const rateOf = (e: number) => (0.15 + 7 * e * e) * density * BUCKET;
            const live = rateOf(energy);
            for (let b = this.lastBucket + 1; b <= bucket; b += 1) {
                const rnd = createVisualizerRng(mixVisualizerSeed(this.seed + b, 0x5ad1));
                if (rnd() >= live) continue;
                this.small.push({ t: (b + rnd()) * BUCKET, x: W * (0.03 + 0.94 * rnd()), y: H * (0.03 + 0.94 * rnd()), R: (2 + rnd() * 3.5) * k, big: false, sat: null, seed: rnd() * 100 });
            }
        }
        this.lastBucket = bucket;
        while (this.small.length && this.small[0].t < T - life) this.small.shift();
    }

    /** 画还活着的雨点：清点进遮罩，水珠进 motion。`size` 乘大雨点的半径和溅开的距离，半径不到 1 像素的不画。 */
    draw(ctx: NebbiaSegments, motion: NebbiaGlassMotion, T: number, refog: number, beadHold: number, size: number) {
        const fogT = refog * 0.3, life = 0.4 + fogT + beadHold * 0.5 + refog;
        let lo = 0, hi = this.big.length;
        while (lo < hi) { const m = (lo + hi) >> 1; if (this.big[m].t < T - life) lo = m + 1; else hi = m; }
        ctx.setTransform(MASK_SCALE, 0, 0, MASK_SCALE, 0, 0);
        const one = (h: Hit, s: number) => {
            const R = h.R * s;
            const age = T - h.t;
            const v = 1 - smooth(clamp((age - 0.4) / fogT));
            const bv = 1 - smooth(clamp((age - 0.4 - beadHold * 0.5) / refog));
            // 大雨点砸开的清点比水珠略大一圈、很快回雾，不然显成一个暗环
            if (h.big && v > 0.002) {
                for (let j = 0; j < 7; j += 1) {
                    const a = h.seed + j * 0.9, d = R * 0.3;
                    const x = h.x + Math.cos(a) * d, y = h.y + Math.sin(a * 1.3) * d;
                    ctx.moveTo(x, y);
                    ctx.lineTo(x + 0.1, y);
                }
                ctx.stroke(R * 1.3, v);
            }
            if (bv > 0.01) {
                // 刚砸上时拍扁、横向摊开，0.12 秒内回弹
                const sq = Math.exp(-age / 0.05);
                motion.put(h.x, h.y + R * 0.1, R * 0.9 * (0.6 + 0.4 * bv), bv, 1 + 0.5 * sq, 1 - 0.35 * sq);
                if (h.sat) for (const [dx0, dy0, r] of h.sat) {
                    const out = clamp(age / 0.08), dx = dx0 * s, dy = dy0 * s;
                    motion.put(h.x + dx * out, h.y + dy * out, r * (0.55 + 0.45 * bv), bv * out);
                }
            }
        };
        if (size > 0) for (let i = lo; i < this.big.length && this.big[i].t <= T; i += 1) if (this.big[i].R * size >= 1) one(this.big[i], size);
        for (const h of this.small) if (h.t <= T) one(h, 1);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
    }

    /** 排好的大雨点和还留着的小雨点（单测读）。 */
    scheduled(): { big: readonly Hit[]; small: readonly Hit[] } {
        return { big: this.big, small: this.small };
    }

    /** 一颗雨点从落下到完全消失要几秒。 */
    static lifeOf(refog: number, beadHold: number) {
        return 0.4 + refog * 0.3 + beadHold * 0.5 + refog;
    }
}
