/**
 * 全局背景库（v1.3）：照片 / 渐变 / 相册自选。
 * 选中后作为所有页面背后的全局背景，与配色主题互相独立。
 */
export interface GradientDef {
  angle: number;
  stops: [string, number][];
}

export interface BgItem {
  id: string;
  name: string;
  kind: 'photo' | 'gradient';
  /** 照片相对路径（public/） */
  src?: string;
  grad?: GradientDef;
  /** 整体偏暗（决定玻璃加厚方向） */
  dark: boolean;
  group: '新背景' | '主题照片' | '渐变';
}

export const gradientCss = (g: GradientDef) => `linear-gradient(${g.angle}deg, ${g.stops.map(([c, p]) => `${c} ${p}%`).join(', ')})`;

export const BACKGROUNDS: BgItem[] = [
  { id: 'aurora', name: '极光雪原', kind: 'photo', src: 'bg/aurora.webp', dark: true, group: '新背景' },
  { id: 'stars', name: '星空', kind: 'photo', src: 'bg/stars.webp', dark: true, group: '新背景' },
  { id: 'sea', name: '海洋', kind: 'photo', src: 'bg/sea.webp', dark: false, group: '新背景' },
  { id: 'sunset', name: '日落', kind: 'photo', src: 'bg/sunset.webp', dark: false, group: '新背景' },
  { id: 'city', name: '城市夜景', kind: 'photo', src: 'bg/city.webp', dark: true, group: '新背景' },
  { id: 'p-lavender', name: '薰衣草', kind: 'photo', src: 'bg/lavender.webp', dark: false, group: '主题照片' },
  { id: 'p-clover', name: '四叶草', kind: 'photo', src: 'bg/clover.webp', dark: false, group: '主题照片' },
  { id: 'p-peach', name: '蜜桃', kind: 'photo', src: 'bg/peach.webp', dark: false, group: '主题照片' },
  { id: 'p-night', name: '夜色', kind: 'photo', src: 'bg/night.webp', dark: true, group: '主题照片' },
  { id: 'p-satin', name: '银缎', kind: 'photo', src: 'bg/satin.webp', dark: false, group: '主题照片' },
  { id: 'p-scrapbook', name: '手账', kind: 'photo', src: 'bg/scrapbook.webp', dark: false, group: '主题照片' },
  { id: 'p-vampire', name: '血色报纸', kind: 'photo', src: 'bg/vampire.webp', dark: true, group: '主题照片' },
  { id: 'p-mint', name: '薄荷', kind: 'photo', src: 'bg/mint.webp', dark: false, group: '主题照片' },
  { id: 'p-ocean', name: '深海', kind: 'photo', src: 'bg/ocean.webp', dark: true, group: '主题照片' },
  { id: 'g-dawn', name: '晨雾', kind: 'gradient', grad: { angle: 165, stops: [['#fde2e4', 0], ['#e2ece9', 55], ['#cddafd', 100]] }, dark: false, group: '渐变' },
  { id: 'g-peach', name: '蜜桃汽水', kind: 'gradient', grad: { angle: 160, stops: [['#ffd6a5', 0], ['#ffadad', 50], ['#bdb2ff', 100]] }, dark: false, group: '渐变' },
  { id: 'g-glacier', name: '冰川', kind: 'gradient', grad: { angle: 175, stops: [['#e0fbfc', 0], ['#98c1d9', 55], ['#3d5a80', 100]] }, dark: false, group: '渐变' },
  { id: 'g-dusk', name: '薄暮', kind: 'gradient', grad: { angle: 170, stops: [['#2b1055', 0], ['#7597de', 70], ['#f6c6ea', 100]] }, dark: true, group: '渐变' },
  { id: 'g-aurora', name: '极光渐变', kind: 'gradient', grad: { angle: 160, stops: [['#0f2027', 0], ['#2c5364', 45], ['#3be8b0', 75], ['#a855f7', 100]] }, dark: true, group: '渐变' },
  { id: 'g-midnight', name: '午夜紫', kind: 'gradient', grad: { angle: 180, stops: [['#141e30', 0], ['#243b55', 60], ['#4b2c5e', 100]] }, dark: true, group: '渐变' },
];

export const CUSTOM_BG_ID = 'custom';

export function getBg(id: string): BgItem | undefined {
  return BACKGROUNDS.find((b) => b.id === id);
}

/** 当前背景的显示名 */
export function bgName(id: string, themeName: string): string {
  if (!id) return `跟随主题 · ${themeName}`;
  if (id === CUSTOM_BG_ID) return '相册照片';
  return getBg(id)?.name ?? `跟随主题 · ${themeName}`;
}
