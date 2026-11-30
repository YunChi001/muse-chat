/**
 * 玻璃引擎（v1.3）：全局背景 → 亮度图 → 自适应边光；SVG 折射滤镜。
 *
 * 性能原则（真机反馈后定下）：
 *  - 亮度图只在背景/主题变化时重建一次（64×64 离屏 canvas）。
 *  - 边光只在“滚动结束 / 页面切换结束 / 尺寸变化 / 新消息”后计算一次，绝不逐帧。
 *  - 每次只处理视口内的玻璃元素（最多 160 个），且只在值变化时写 style。
 */
import { BACKGROUNDS, CUSTOM_BG_ID, getBg, gradientCss, type GradientDef } from './backgrounds';
import { coverRect, edgeRims, LumaMap, LUMA_SIZE, rimCss } from './luma';
import { rimFactor } from './tune';

export interface SceneInput {
  bgId: string;
  bgImage: string;
  bgDim: number;
  /** 主题照片与面纱（bgId 为空时） */
  themePhoto?: string;
  themeVeil?: string;
  themeSolid: string;
}

/** 当前全局背景的 CSS 源（url(...) 或渐变）；跟随主题时返回 null */
export function bgSource(bgId: string, bgImage: string): string | null {
  if (!bgId) return null;
  if (bgId === CUSTOM_BG_ID) return bgImage ? `url("${bgImage}")` : null;
  const b = getBg(bgId);
  if (!b) return null;
  if (b.kind === 'gradient' && b.grad) return gradientCss(b.grad);
  return `url("${new URL(b.src!, document.baseURI).href}")`;
}

/* ---------------- 亮度图 ---------------- */

let lumaKey = '';
let luma: LumaMap | null = null;
let lumaPending: Promise<LumaMap | null> | null = null;

function parseColor(c: string): [number, number, number] {
  const m = c.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (m) {
    let h = m[1];
    if (h.length === 3) h = h.split('').map((x) => x + x).join('');
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const r = c.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/);
  if (r) return [+r[1], +r[2], +r[3]];
  return [200, 200, 210];
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => res(img);
    img.onerror = rej;
    img.src = src;
  });
}

function drawGradient(ctx: CanvasRenderingContext2D, g: GradientDef, w: number, h: number) {
  const a = (g.angle * Math.PI) / 180;
  const dx = Math.sin(a), dy = -Math.cos(a);
  const len = Math.abs(w * dx) + Math.abs(h * dy);
  const cx = w / 2, cy = h / 2;
  const lg = ctx.createLinearGradient(cx - (dx * len) / 2, cy - (dy * len) / 2, cx + (dx * len) / 2, cy + (dy * len) / 2);
  for (const [c, p] of g.stops) lg.addColorStop(p / 100, c);
  ctx.fillStyle = lg;
  ctx.fillRect(0, 0, w, h);
}

/** 面纱是若干 rgba 的竖向渐变，近似画上去 */
function drawVeil(ctx: CanvasRenderingContext2D, veil: string, w: number, h: number) {
  const cols = [...veil.matchAll(/rgba\([^)]*\)/g)].map((m) => m[0]);
  if (!cols.length) return;
  const lg = ctx.createLinearGradient(0, 0, 0, h);
  cols.forEach((c, i) => lg.addColorStop(cols.length === 1 ? 0 : i / (cols.length - 1), c));
  ctx.fillStyle = lg;
  ctx.fillRect(0, 0, w, h);
}

export async function buildLumaMap(s: SceneInput, vw = window.innerWidth, vh = window.innerHeight): Promise<LumaMap | null> {
  const key = JSON.stringify([s.bgId, s.bgId === CUSTOM_BG_ID ? s.bgImage.length + s.bgImage.slice(-64) : '', s.bgDim, s.themePhoto, s.themeVeil, s.themeSolid, Math.round(vw / vh * 20)]);
  if (key === lumaKey && luma) return luma;
  if (key === lumaKey && lumaPending) return lumaPending;
  lumaKey = key;
  lumaPending = (async () => {
    const W = LUMA_SIZE, H = LUMA_SIZE;
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    const solid = parseColor(s.themeSolid);
    ctx.fillStyle = `rgb(${solid.join(',')})`;
    ctx.fillRect(0, 0, W, H);
    try {
      const bg = s.bgId ? (s.bgId === CUSTOM_BG_ID ? null : getBg(s.bgId)) : null;
      const photo = s.bgId === CUSTOM_BG_ID ? s.bgImage : bg?.kind === 'photo' ? bg.src : !s.bgId ? s.themePhoto : undefined;
      if (bg?.kind === 'gradient' && bg.grad) drawGradient(ctx, bg.grad, W, H);
      else if (photo) {
        const img = await loadImage(photo.startsWith('data:') ? photo : new URL(photo, document.baseURI).href);
        const r = coverRect(img.naturalWidth, img.naturalHeight, vw, vh);
        ctx.drawImage(img, r.sx, r.sy, r.sw, r.sh, 0, 0, W, H);
      }
      if (!s.bgId && s.themeVeil) drawVeil(ctx, s.themeVeil, W, H);
      if (s.bgId && s.bgDim > 0) {
        ctx.fillStyle = `rgba(0,0,0,${s.bgDim})`;
        ctx.fillRect(0, 0, W, H);
      }
    } catch {
      /* 图片加载失败：用纯色 */
    }
    const data = ctx.getImageData(0, 0, W, H).data;
    luma = new LumaMap(W, H, data);
    lumaPending = null;
    return luma;
  })();
  return lumaPending;
}

export const currentLuma = () => luma;

/* ---------------- 自适应边光 ---------------- */

/** 有边光的玻璃表面（与 glass.css 保持一致；去掉极小的按钮，省计算） */
export const RIM_SELECTOR = [
  '.circle-btn', '.pill-group', '.np-card', '.music-card', '.input-pill', '.plus-btn', '.card', '.list-item', '.tabbar', '.search-bar',
  '.seg', '.chip', '.btn', '.reply-bar', '.sys-msg span', '.thought-pill', '.thought-card', '.bubble.ai', '.bubble.me', '.bubble.img',
  '.sheet', '.dialog', '.toast', '.banner', '.send-btn', '.fab', '.gs-card', '.gs-sheet', '.mini-player', '.disc-stage', '.media-bubble',
].join(',');

const MAX_ELEMS = 160;
const cache = new WeakMap<Element, string>();
let enabled = false;
let rimK = 1;
let angle = 330;
let timer: ReturnType<typeof setTimeout> | null = null;
let started = false;

function clearAll() {
  document.querySelectorAll('[data-rim]').forEach((el) => {
    el.removeAttribute('data-rim');
    const st = (el as HTMLElement).style;
    st.removeProperty('--rt');
    st.removeProperty('--rl');
    st.removeProperty('--rr');
    st.removeProperty('--rb');
    cache.delete(el);
  });
}

/** 立刻按当前位置计算一次（视口内元素） */
export function updateRims() {
  if (!enabled || !luma) return;
  const vw = window.innerWidth, vh = window.innerHeight;
  const els = document.querySelectorAll<HTMLElement>(RIM_SELECTOR);
  let n = 0;
  for (const el of els) {
    if (n >= MAX_ELEMS) break;
    const r = el.getBoundingClientRect();
    if (r.width < 8 || r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) continue;
    n++;
    const e = edgeRims(luma, r, vw, vh, rimK, angle);
    const sig = `${rimCss(e.t)}|${rimCss(e.l)}|${rimCss(e.r)}|${rimCss(e.b)}`;
    if (cache.get(el) === sig) continue;
    cache.set(el, sig);
    el.style.setProperty('--rt', rimCss(e.t));
    el.style.setProperty('--rl', rimCss(e.l));
    el.style.setProperty('--rr', rimCss(e.r));
    el.style.setProperty('--rb', rimCss(e.b));
    if (!el.hasAttribute('data-rim')) el.setAttribute('data-rim', '');
  }
  lastCount = n;
}

let lastCount = 0;
export const rimStats = () => ({ enabled, elements: lastCount });

/** 安排一次计算（去抖：滚动结束 / 动画结束后） */
export function scheduleRims(delay = 140) {
  if (!enabled) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    // 页面切换动画中不算（会强制布局、抢动画帧）；放到浏览器空闲时
    if (document.documentElement.classList.contains('nav-anim')) return scheduleRims(200);
    const ric = (window as any).requestIdleCallback as ((cb: () => void, o?: { timeout: number }) => number) | undefined;
    if (ric) ric(updateRims, { timeout: 600 });
    else updateRims();
  }, delay);
}

function start() {
  if (started) return;
  started = true;
  const onScroll = () => scheduleRims(160);
  document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  window.addEventListener('resize', () => scheduleRims(200), { passive: true });
  // 新消息 / 换页：DOM 子树变化后 350ms 统一算一次
  const mo = new MutationObserver(() => scheduleRims(350));
  const root = document.getElementById('root');
  if (root) mo.observe(root, { childList: true, subtree: true });
}

export function configureRims(opts: { enabled: boolean; rim: number; angle: number }) {
  enabled = opts.enabled;
  rimK = rimFactor(opts.rim);
  angle = opts.angle;
  document.documentElement.dataset.rimAdapt = enabled ? 'on' : 'off';
  if (!enabled) {
    clearAll();
    return;
  }
  start();
  // 参数变了：清缓存强制重写
  document.querySelectorAll('[data-rim]').forEach((el) => cache.delete(el));
  scheduleRims(60);
}

/* ---------------- 折射（SVG feDisplacementMap + backdrop-filter: url()） ---------------- */

/** Chromium 系（含 Android WebView）才真正支持 backdrop-filter 里的 url() 滤镜 */
export function refractionSupported(): boolean {
  if (typeof navigator === 'undefined' || typeof CSS === 'undefined' || !CSS.supports) return false;
  const ua = navigator.userAgent;
  const m = ua.match(/Chrom(?:e|ium)\/(\d+)/);
  if (!m || /Firefox|FxiOS/.test(ua) || +m[1] < 76) return false;
  return CSS.supports('backdrop-filter', 'url(#a) blur(1px)') || CSS.supports('-webkit-backdrop-filter', 'url(#a) blur(1px)');
}

const LENS_MAP =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" preserveAspectRatio="none"><defs><linearGradient id="x"><stop offset="0" stop-color="#f00"/><stop offset=".14" stop-color="#800000"/><stop offset=".86" stop-color="#800000"/><stop offset="1" stop-color="#000"/></linearGradient><linearGradient id="y" x2="0" y2="1"><stop offset="0" stop-color="#0f0"/><stop offset=".14" stop-color="#008000"/><stop offset=".86" stop-color="#008000"/><stop offset="1" stop-color="#000"/></linearGradient></defs><rect width="200" height="200" fill="url(#x)"/><rect width="200" height="200" fill="url(#y)" style="mix-blend-mode:screen"/></svg>`,
  );

export function ensureRefractFilter(): SVGSVGElement {
  let svg = document.getElementById('muse-glass-filters') as SVGSVGElement | null;
  if (svg) return svg;
  const ns = 'http://www.w3.org/2000/svg';
  svg = document.createElementNS(ns, 'svg');
  svg.id = 'muse-glass-filters';
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'position:absolute;width:0;height:0;pointer-events:none';
  svg.innerHTML = `<defs><filter id="mg-refract" x="0" y="0" width="1" height="1" primitiveUnits="objectBoundingBox" color-interpolation-filters="sRGB">
<feImage x="0" y="0" width="1" height="1" preserveAspectRatio="none" href="${LENS_MAP}" result="lens"/>
<feDisplacementMap id="mg-lens" in="SourceGraphic" in2="lens" scale="0.06" xChannelSelector="R" yChannelSelector="G" result="a"/>
<feTurbulence type="fractalNoise" baseFrequency="1.8 2.6" numOctaves="2" seed="7" result="n"/>
<feDisplacementMap id="mg-noise" in="a" in2="n" scale="0.02" xChannelSelector="R" yChannelSelector="G"/>
</filter></defs>`;
  document.body.appendChild(svg);
  return svg;
}

/** 折射强度（0–300%）→ 位移量；0 或不支持 / 轻量档时关闭 */
export function refractScales(refract: number) {
  const k = Math.max(0, refract) / 100;
  return { lens: +(0.05 * k).toFixed(4), noise: +(0.016 * k).toFixed(4) };
}

export function configureRefraction(refract: number, glassMode: 'full' | 'lite' | 'off') {
  const root = document.documentElement;
  const on = refract > 0 && glassMode === 'full' && refractionSupported();
  root.dataset.refract = on ? 'on' : 'off';
  if (!on) return;
  const svg = ensureRefractFilter();
  const sc = refractScales(refract);
  svg.querySelector('#mg-lens')?.setAttribute('scale', String(sc.lens));
  svg.querySelector('#mg-noise')?.setAttribute('scale', String(sc.noise));
}

export { BACKGROUNDS };
