import { extractRepresentativeColorsFromPixels } from './colorPalette';
import { oklabDistance, oklabToSrgb, srgbToOklab, type Oklab } from './oklab';
import { rgbToHex, smoothstep } from './themeColorMath';

// src/utils/colorExtractor.ts
// 内置主题按封面色块的面积和色度取色，背景仍沿用按像素数量加权的色板。

/**
 * 把图片缩到 50×50 读出像素（crossOrigin 匿名请求）。图片加载失败、没有 CORS 头、画布被污染（读像素抛
 * SecurityError）时都返回 null。silent：失败时不打 warn（墙上一批头像取色时用，失败只是回退）。
 */
export const loadImagePixels = (imageUrl: string, { silent = false }: { silent?: boolean } = {}): Promise<Uint8ClampedArray | null> => (
    new Promise(resolve => {
        const img = new Image();
        img.crossOrigin = 'Anonymous';

        img.onload = () => {
            const canvas = document.createElement('canvas');
            const ctx = canvas.getContext('2d');
            if (!ctx) {
                resolve(null);
                return;
            }

            // 固定像素预算，避免大封面增加聚类开销。
            const width = 50;
            const height = 50;
            canvas.width = width;
            canvas.height = height;

            try {
                // 高质量缩放能减少 JPEG 噪点的干扰，旧 WebView 缺少质量选项时沿用默认插值。
                ctx.imageSmoothingEnabled = true;
                if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
                ctx.drawImage(img, 0, 0, width, height);
                resolve(ctx.getImageData(0, 0, width, height).data);
            } catch (error) {
                // 画布被跨源图片污染时 getImageData 抛错；不吞掉的话这个 Promise 永远不 resolve。
                if (!silent) console.warn('[ColorExtractor] 读取封面像素失败', error);
                resolve(null);
            }
        };

        img.onerror = () => {
            // 事件对象包含可能带签名的图片地址，日志只记录失败阶段。
            if (!silent) console.warn('[ColorExtractor] 加载封面失败', { stage: 'load', complete: img.complete });
            resolve(null);
        };
        img.src = imageUrl;
    })
);

type Cluster = Oklab & { weight: number; };

const MIN_ALPHA = 128;
// 聚类前先合并感知上接近的像素，减少每轮扫描的颜色数。
const BIN_LIGHTNESS = 0.04;
const BIN_CHROMA_AXIS = 0.025;
const CLUSTER_ITERATIONS = 8;
// 相邻色差太小时略过同一个色块的深浅变化。
const MIN_PICK_DISTANCE = 0.06;

const binPixels = (imageData: Uint8ClampedArray): Cluster[] => {
    const bins = new Map<string, Cluster>();
    for (let index = 0; index < imageData.length; index += 4) {
        if (imageData[index + 3] < MIN_ALPHA) continue;
        const lab = srgbToOklab({ r: imageData[index], g: imageData[index + 1], b: imageData[index + 2] });
        const key = `${Math.round(lab.L / BIN_LIGHTNESS)}:${Math.round(lab.a / BIN_CHROMA_AXIS)}:${Math.round(lab.b / BIN_CHROMA_AXIS)}`;
        const bin = bins.get(key);
        if (bin) {
            bin.L += lab.L;
            bin.a += lab.a;
            bin.b += lab.b;
            bin.weight += 1;
        } else {
            bins.set(key, { ...lab, weight: 1 });
        }
    }
    return [...bins.values()].map(({ L, a, b, weight }) => ({ L: L / weight, a: a / weight, b: b / weight, weight }));
};

// 加权 k-means 先取面积最大的颜色，随后按权重乘最近中心距离的平方选种子，保证重复取色一致。
const clusterBins = (bins: Cluster[], clusterCount: number): Cluster[] => {
    const centers: Oklab[] = [];
    const heaviest = bins.reduce((best, bin) => (bin.weight > best.weight ? bin : best), bins[0]);
    centers.push(heaviest);
    while (centers.length < clusterCount) {
        let next: Cluster | null = null;
        let nextScore = 0;
        for (const bin of bins) {
            let nearest = Infinity;
            for (const center of centers) nearest = Math.min(nearest, oklabDistance(bin, center));
            const score = bin.weight * nearest * nearest;
            if (score > nextScore) {
                nextScore = score;
                next = bin;
            }
        }
        if (!next) break;
        centers.push(next);
    }

    let clusters: Cluster[] = [];
    for (let iteration = 0; iteration < CLUSTER_ITERATIONS; iteration += 1) {
        const sums = centers.map(() => ({ L: 0, a: 0, b: 0, weight: 0 }));
        for (const bin of bins) {
            let nearestIndex = 0;
            let nearestDistance = Infinity;
            for (let index = 0; index < centers.length; index += 1) {
                const distance = oklabDistance(bin, centers[index]);
                if (distance < nearestDistance) {
                    nearestDistance = distance;
                    nearestIndex = index;
                }
            }
            const sum = sums[nearestIndex];
            sum.L += bin.L * bin.weight;
            sum.a += bin.a * bin.weight;
            sum.b += bin.b * bin.weight;
            sum.weight += bin.weight;
        }
        clusters = sums
            .filter(sum => sum.weight > 0)
            .map(sum => ({ L: sum.L / sum.weight, a: sum.a / sum.weight, b: sum.b / sum.weight, weight: sum.weight }));
        centers.splice(0, centers.length, ...clusters);
    }
    return clusters;
};

// 压低不足约 1% 的高饱和贴纸和噪点的权重。灰色保留最低分，让纯灰封面也能按面积取色。
const scoreCluster = (cluster: Cluster, totalWeight: number) => {
    const share = cluster.weight / totalWeight;
    const area = Math.sqrt(share) * (0.1 + 0.9 * smoothstep(0.004, 0.03, share));
    const chroma = 0.2 + 0.8 * smoothstep(0.02, 0.13, Math.hypot(cluster.a, cluster.b));
    const lightness = 0.25 + 0.75 * Math.max(0, 1 - ((cluster.L - 0.62) / 0.42) ** 2);
    return area * chroma * lightness;
};

/** 在 OKLab 中聚类，综合面积、色度和亮度排列主题候选色，再按感知色差去重。 */
export const extractThemeColorsFromPixels = (imageData: Uint8ClampedArray, count: number): string[] => {
    if (count <= 0) return [];
    const bins = binPixels(imageData);
    if (bins.length === 0) return [];

    const clusters = clusterBins(bins, Math.min(bins.length, Math.max(count + 3, 8)));
    const totalWeight = clusters.reduce((sum, cluster) => sum + cluster.weight, 0);
    const ranked = clusters
        .map(cluster => ({ cluster, score: scoreCluster(cluster, totalWeight) }))
        .sort((left, right) => right.score - left.score);

    const picks: Cluster[] = [];
    for (const { cluster } of ranked) {
        if (picks.length >= count) break;
        if (picks.every(pick => oklabDistance(pick, cluster) >= MIN_PICK_DISTANCE)) {
            picks.push(cluster);
        }
    }
    return picks.map(pick => rgbToHex(oklabToSrgb(pick)));
};

/** 获取内置主题候选色，图片不可读时保留无封面回退流程。 */
export const extractColors = async (imageUrl: string, count: number = 5): Promise<string[]> => {
    const pixels = await loadImagePixels(imageUrl);
    return pixels ? extractThemeColorsFromPixels(pixels, count) : [];
};

export const extractRepresentativeColors = async (
    imageUrl: string,
    count: number = 5,
): Promise<string[]> => {
    const pixels = await loadImagePixels(imageUrl);
    return pixels ? extractRepresentativeColorsFromPixels(pixels, count) : [];
};
