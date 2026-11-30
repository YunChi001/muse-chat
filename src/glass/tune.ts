/**
 * 玻璃工坊（v1.3）—— 用户可调的磨砂玻璃参数。
 * 纯函数：参数定义 / 范围 / 夹取 / 推导 CSS 变量，方便单测。
 */

export interface GlassTune {
  /** 模糊 px（0–60） */
  blur: number;
  /** 饱和 %（50–300） */
  sat: number;
  /** 透光：玻璃着色/乳白层的浓度 %（0–100，50 = 主题原值） */
  tint: number;
  /** 边光强度 %（0–300） */
  rim: number;
  /** 边线粗细 px（0.25–4，可亚像素） */
  rimWidth: number;
  /** 折射 %（0–300，0 = 关） */
  refract: number;
  /** 圆角 px（0–48），作用于卡片 / 弹层 / 大面板 */
  radius: number;
  /** 噪点颗粒 %（0–100） */
  grain: number;
  /** 高光角度：光从哪个方向来，0° = 正上方，顺时针 */
  angle: number;
}

export type TuneKey = keyof GlassTune;

export const DEFAULT_TUNE: GlassTune = {
  blur: 26,
  sat: 180,
  tint: 50,
  rim: 100,
  rimWidth: 1,
  refract: 0,
  radius: 26,
  grain: 55,
  angle: 330,
};

/** [min, max, step, 单位] */
export const TUNE_RANGES: Record<TuneKey, [number, number, number, string]> = {
  blur: [0, 60, 1, 'px'],
  sat: [50, 300, 5, '%'],
  tint: [0, 100, 1, '%'],
  rim: [0, 300, 5, '%'],
  rimWidth: [0.25, 4, 0.25, 'px'],
  refract: [0, 300, 5, '%'],
  radius: [0, 48, 1, 'px'],
  grain: [0, 100, 1, '%'],
  angle: [0, 360, 5, '°'],
};

export const TUNE_LABELS: Record<TuneKey, string> = {
  blur: '模糊',
  sat: '饱和',
  tint: '透光',
  rim: '边光',
  rimWidth: '边线',
  refract: '折射',
  radius: '圆角',
  grain: '噪点',
  angle: '高光',
};

/** 主滑杆（和参考图同顺序）+ 附加滑杆 */
export const MAIN_KEYS: TuneKey[] = ['blur', 'sat', 'tint', 'rim', 'rimWidth', 'refract', 'radius'];
export const EXTRA_KEYS: TuneKey[] = ['grain', 'angle'];

export function clamp(v: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, v));
}

/** 夹到范围内并对齐步长；非数字回落默认值 */
export function clampTuneValue(key: TuneKey, v: unknown): number {
  const [lo, hi, step] = TUNE_RANGES[key];
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return DEFAULT_TUNE[key];
  const snapped = Math.round((clamp(n, lo, hi) - lo) / step) * step + lo;
  return +clamp(snapped, lo, hi).toFixed(4);
}

/** 任意（可能残缺 / 被篡改的）存档 → 合法完整参数 */
export function clampTune(t: Partial<Record<TuneKey, unknown>> | null | undefined): GlassTune {
  const out = { ...DEFAULT_TUNE };
  if (!t || typeof t !== 'object') return out;
  for (const k of Object.keys(DEFAULT_TUNE) as TuneKey[]) if (k in t) out[k] = clampTuneValue(k, t[k]);
  return out;
}

export function formatTune(key: TuneKey, v: number): string {
  const unit = TUNE_RANGES[key][3];
  const s = key === 'rimWidth' ? String(+v.toFixed(2)) : String(Math.round(v));
  return s + unit;
}

/* ---------------- 颜色工具 ---------------- */

const RGBA_RE = /rgba\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)/g;

/** 把字符串（纯色或渐变）里所有 rgba() 的 alpha 乘以 k，夹到 [0, max] */
export function scaleAlpha(css: string, k: number, max = 1): string {
  return css.replace(RGBA_RE, (_m, r, g, b, a) => `rgba(${r},${g},${b},${+clamp(Number(a) * k, 0, max).toFixed(3)})`);
}

/** 透光 → 着色浓度倍率：50% = 1（主题原值），0% = 0（几乎全透明），100% = 2 */
export function tintFactor(tint: number) {
  return clamp(tint, 0, 100) / 50;
}

/** 边光强度倍率 */
export function rimFactor(rim: number) {
  return clamp(rim, 0, 300) / 100;
}

/** 光照方向 → 各边权重（0.35–1），默认左上来光：上 > 左 > 右 > 下 */
export function edgeWeights(angleDeg: number) {
  const w = (edge: number) => 0.35 + 0.65 * (0.5 + 0.5 * Math.cos(((edge - angleDeg) * Math.PI) / 180));
  return { t: w(0), r: w(90), b: w(180), l: w(270) };
}

export const noiseSvg = (rgb: '0' | '1', a: number) =>
  `url("data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="140" height="140"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 ${rgb} 0 0 0 0 ${rgb} 0 0 0 0 ${rgb} 0 0 0 ${a.toFixed(3)} 0"/></filter><rect width="140" height="140" filter="url(#n)"/></svg>`,
  )}")`;

export interface DeriveCtx {
  dark: boolean;
  /** 全局背景是照片 / 渐变（而不是主题自带的） */
  customBg: boolean;
  /** 全局背景整体偏暗（0–1 平均亮度 < .45） */
  bgDark: boolean;
}

const FILL_KEYS = ['--g-fill', '--g-ai', '--g-ai-tail', '--g-me', '--g-bar', '--g-thought'];

/**
 * 主题玻璃变量 + 用户参数 → 最终 CSS 变量。
 * themeGlass 为主题合并后的 --g-* 表（含 GLASS_LIGHT/DARK 默认值）。
 */
export function deriveGlassVars(themeGlass: Record<string, string>, tune: GlassTune, ctx: DeriveCtx): Record<string, string> {
  const out: Record<string, string> = {};
  // 主题自带的模糊比例（像素主题只有 3px，保持它“几乎不糊”的复古感）
  const baseBlur = parseFloat(themeGlass['--g-blur'] ?? '20') || 20;
  const ratio = baseBlur / 20;
  const b = tune.blur * ratio;
  out['--g-blur'] = `${b.toFixed(1)}px`;
  out['--g-blur-sm'] = `${(b * 0.62).toFixed(1)}px`;
  out['--g-blur-lg'] = `${Math.min(80, b * 1.35).toFixed(1)}px`;
  out['--g-sat'] = `${Math.round(ctx.dark ? 100 + (tune.sat - 100) * 0.7 : tune.sat)}%`;

  // 透光：等比缩放着色层 alpha。照片背景 + 浅色主题压在深色背景上时略加厚，保证文字可读
  let k = tintFactor(tune.tint);
  if (ctx.customBg) k *= ctx.dark === ctx.bgDark ? 1.08 : 1.3;
  for (const key of FILL_KEYS) if (themeGlass[key]) out[key] = scaleAlpha(themeGlass[key], k, 0.97);
  // 弹层（sheet / dialog）需要可读：只跟随一半
  if (themeGlass['--g-strong']) out['--g-strong'] = scaleAlpha(themeGlass['--g-strong'], 0.55 + 0.45 * k, 0.97);

  // 边光
  const rk = rimFactor(tune.rim);
  for (const key of ['--g-rim-hi', '--g-rim-mid', '--g-rim-lo', '--g-rim-bot', '--g-rim-left'])
    if (themeGlass[key]) out[key] = scaleAlpha(themeGlass[key], rk, 1);
  out['--g-rim-k'] = rk.toFixed(3);
  const themeW = parseFloat(themeGlass['--g-rim-w'] ?? '1') || 1;
  out['--g-rim-w'] = `${(tune.rimWidth * themeW).toFixed(2)}px`;
  // 边光 > 100% 时再加一圈柔和外发光
  const glowA = clamp((rk - 1) * 0.22, 0, 0.45);
  out['--g-rim-glow'] = glowA > 0 ? `0 0 ${(4 + rk * 3).toFixed(0)}px rgba(255,255,255,${glowA.toFixed(3)})` : '0 0 0 0 transparent';

  // 光照角度：sheen 渐变方向 = 背光方向
  const sheenAngle = (tune.angle + 180) % 360;
  if (themeGlass['--g-sheen'] && !themeGlass['--g-sheen'].includes('transparent, transparent'))
    out['--g-sheen'] = themeGlass['--g-sheen'].replace(/linear-gradient\(\s*\d+deg/, `linear-gradient(${sheenAngle}deg`);
  out['--g-angle'] = `${sheenAngle}deg`;
  const ew = edgeWeights(tune.angle);
  out['--g-ew-t'] = ew.t.toFixed(3);
  out['--g-ew-l'] = ew.l.toFixed(3);

  // 噪点
  out['--g-grain'] = tune.grain <= 0 ? 'linear-gradient(transparent, transparent)' : noiseSvg(ctx.dark ? '1' : '0', (tune.grain / 100) * (ctx.dark ? 0.085 : 0.075));

  out['--g-radius'] = `${tune.radius}px`;
  out['--g-refract'] = String(tune.refract);
  return out;
}
