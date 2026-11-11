import type { NebbiaAquaUniforms } from './nebbiaGlUtils';
import { NebbiaJellies } from './nebbiaJellies';
import { NEBBIA_MAX_BURSTS, NEBBIA_MAX_JELLIES, type NebbiaTuning } from './types';

// src/components/visualizer/nebbia/nebbiaAquarium.ts
// 水族箱每帧写入同一份 uniform：水母与水草按原有固定时钟缓慢运动，车机不请求智能拍点。

type Rgb = [number, number, number];

export class NebbiaAquarium {
    private readonly jellies = new NebbiaJellies();
    private readonly out: NebbiaAquaUniforms = {
        jelly: new Float32Array(NEBBIA_MAX_JELLIES * 4),
        jellyColor: new Float32Array(NEBBIA_MAX_JELLIES * 4),
        count: 0,
        bubbles: 0,
        sway: new Float32Array(4),
        weedIdle: 1,
        bursts: new Float32Array(NEBBIA_MAX_BURSTS * 4),
        burstCount: 0,
        beatRows: 0,
        spotScale: 1,
    };
    setPalette(la: Rgb, lb: Rgb, lc: Rgb) {
        this.jellies.setPalette(la, lb, lc);
    }

    /**
     * 走一帧：dt 是窗外时钟走的秒数（暂停时 0），time 是窗外时钟，aspect 是画面宽高比；
     * 返回这一帧给着色器的水族箱 uniform（同一个对象，每帧改写）。
     */
    step(dt: number, time: number, aspect: number, tuning: NebbiaTuning): NebbiaAquaUniforms {
        const { out } = this;
        // 保留官方水母自运动与水草慢摆，车机不请求拍点分析。
        this.jellies.step(out, dt, time, aspect, tuning);
        out.bubbles = tuning.bubbles;
        return out;
    }
}
