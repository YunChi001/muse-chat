/**
 * 自适应边光的亮度图（纯函数，可单测）。
 * 背景被缩成 64×64 的亮度/颜色网格；每块玻璃取其上、左、右、下四条边下方的平均亮度，
 * 暗处给更亮的白色边光，亮处给更淡、偏深的“反差”边光，并略微染上当地背景色。
 */
import { clamp, edgeWeights } from './tune';

export const LUMA_SIZE = 64;

/** 感知亮度（HSP），0–1 */
export function perceivedLuma(r: number, g: number, b: number): number {
  return Math.sqrt(0.299 * r * r + 0.587 * g * g + 0.114 * b * b) / 255;
}

export class LumaMap {
  readonly luma: Float32Array;
  constructor(readonly w: number, readonly h: number, readonly rgb: Uint8ClampedArray) {
    this.luma = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) this.luma[i] = perceivedLuma(rgb[i * 4], rgb[i * 4 + 1], rgb[i * 4 + 2]);
  }

  static uniform(r: number, g: number, b: number, size = 4): LumaMap {
    const px = new Uint8ClampedArray(size * size * 4);
    for (let i = 0; i < size * size; i++) px.set([r, g, b, 255], i * 4);
    return new LumaMap(size, size, px);
  }

  private idx(x01: number, y01: number) {
    const x = clamp(Math.floor(x01 * this.w), 0, this.w - 1);
    const y = clamp(Math.floor(y01 * this.h), 0, this.h - 1);
    return y * this.w + x;
  }

  sample(x01: number, y01: number): number {
    return this.luma[this.idx(x01, y01)];
  }

  color(x01: number, y01: number): [number, number, number] {
    const i = this.idx(x01, y01) * 4;
    return [this.rgb[i], this.rgb[i + 1], this.rgb[i + 2]];
  }

  /** 沿线段 (x0,y0)→(x1,y1)（归一化坐标）取 n 个点的平均亮度与颜色 */
  line(x0: number, y0: number, x1: number, y1: number, n = 5): { l: number; c: [number, number, number] } {
    let l = 0;
    const c = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0.5 : i / (n - 1);
      const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
      l += this.sample(x, y);
      const cc = this.color(x, y);
      c[0] += cc[0];
      c[1] += cc[1];
      c[2] += cc[2];
    }
    return { l: l / n, c: [c[0] / n, c[1] / n, c[2] / n] };
  }

  average(): number {
    let s = 0;
    for (const v of this.luma) s += v;
    return s / this.luma.length;
  }
}

const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export interface RimColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

/**
 * 背景亮度 → 该处边光颜色。
 * L < .7：白色边光，越暗越亮（1.0 → .30）；L ≥ .7：深色反差边光（.10 → .34）。
 * k = 边光强度倍率；tint = 向当地背景色染色的比例（0–1）。
 */
export function rimForLuma(L: number, local: [number, number, number], k = 1, tint = 0.28, weight = 1): RimColor {
  let r: number, g: number, b: number, a: number;
  if (L < 0.7) {
    a = 1 - 0.7 * smooth(0, 0.7, L);
    // 染色：把背景色提亮后混入白色
    const mx = Math.max(1, local[0], local[1], local[2]);
    const lift = (v: number) => 255 * (0.55 + 0.45 * (v / mx));
    r = 255 + (lift(local[0]) - 255) * tint;
    g = 255 + (lift(local[1]) - 255) * tint;
    b = 255 + (lift(local[2]) - 255) * tint;
  } else {
    a = 0.1 + 0.24 * smooth(0.7, 1, L);
    r = 24 + local[0] * 0.18;
    g = 22 + local[1] * 0.18;
    b = 34 + local[2] * 0.18;
  }
  return { r: Math.round(r), g: Math.round(g), b: Math.round(b), a: +clamp(a * k * weight, 0, 1).toFixed(3) };
}

export const rimCss = (c: RimColor) => `rgba(${c.r},${c.g},${c.b},${c.a})`;

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** 一个元素四条边的边光颜色（视口坐标 → 亮度图坐标） */
export function edgeRims(map: LumaMap, rect: Rect, vw: number, vh: number, k: number, angle: number, tint = 0.28) {
  const x0 = rect.left / vw, x1 = (rect.left + rect.width) / vw;
  const y0 = rect.top / vh, y1 = (rect.top + rect.height) / vh;
  // 往外偏一点点：边线下方的背景
  const ox = 2 / vw, oy = 2 / vh;
  const w = edgeWeights(angle);
  const top = map.line(x0, y0 - oy, x1, y0 - oy);
  const bot = map.line(x0, y1 + oy, x1, y1 + oy);
  const left = map.line(x0 - ox, y0, x0 - ox, y1);
  const right = map.line(x1 + ox, y0, x1 + ox, y1);
  return {
    t: rimForLuma(top.l, top.c, k, tint, w.t),
    b: rimForLuma(bot.l, bot.c, k, tint, w.b),
    l: rimForLuma(left.l, left.c, k, tint, w.l),
    r: rimForLuma(right.l, right.c, k, tint, w.r),
  };
}

/** “cover” 铺满：图片 (iw×ih) 在视口 (vw×vh) 中的映射，返回源矩形 */
export function coverRect(iw: number, ih: number, vw: number, vh: number) {
  const s = Math.max(vw / iw, vh / ih);
  const sw = vw / s, sh = vh / s;
  return { sx: (iw - sw) / 2, sy: (ih - sh) / 2, sw, sh };
}
