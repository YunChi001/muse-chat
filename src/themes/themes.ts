/**
 * 主题系统。配色取自参考截图（docs/REFERENCE_ANALYSIS.md）。
 * 每个主题是一组 CSS 变量 + 可选的背景装饰（SVG）。
 */
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { useSettings } from '../store/settings';
import { deriveGlassVars, DEFAULT_TUNE } from '../glass/tune';
import { getBg, CUSTOM_BG_ID } from '../glass/backgrounds';
import { bgSource } from '../glass/engine';

export interface Theme {
  id: string;
  name: string;
  en: string;
  dark: boolean;
  /** 预览色 */
  preview: { bg: string; ai: string; me: string };
  vars: Record<string, string>;
  decor?: string;
  /** 场景照片（public/bg/*.webp），玻璃后面要有内容才读得出是玻璃 */
  photo?: string;
  /** 照片上的洗白/压暗面纱 */
  veil?: string;
  /** 玻璃材质覆盖项（见 src/glass.css 顶部注释） */
  glass?: Record<string, string>;
}

const svg = (s: string) => `url("data:image/svg+xml;utf8,${encodeURIComponent(s)}")`;

/** 四叶草拼贴（参考 93177/93180 鼠尾草绿主题） */
const cloverDecor = svg(`<svg xmlns="http://www.w3.org/2000/svg" width="360" height="420" viewBox="0 0 360 420">
<g fill="#b9cba8" opacity=".32">
<g transform="translate(300 60) rotate(20)"><circle cx="-7" cy="-7" r="8"/><circle cx="7" cy="-7" r="8"/><circle cx="-7" cy="7" r="8"/><circle cx="7" cy="7" r="8"/><rect x="-1" y="8" width="2" height="16" rx="1"/></g>
<g transform="translate(40 250) rotate(-25) scale(.8)"><circle cx="-7" cy="-7" r="8"/><circle cx="7" cy="-7" r="8"/><circle cx="-7" cy="7" r="8"/><circle cx="7" cy="7" r="8"/><rect x="-1" y="8" width="2" height="16" rx="1"/></g>
<g transform="translate(250 360) rotate(40) scale(.6)"><circle cx="-7" cy="-7" r="8"/><circle cx="7" cy="-7" r="8"/><circle cx="-7" cy="7" r="8"/><circle cx="7" cy="7" r="8"/></g>
</g>
<path d="M140 150c-6-8-18-2-12 8l12 12 12-12c6-10-6-16-12-8z" fill="none" stroke="#c7d3bb" stroke-width="1.4" opacity=".5"/>
<g stroke="#cfd9c4" stroke-width="1" opacity=".45" fill="none"><path d="M60 60q20-12 40 0t40 0"/><path d="M200 230q16-10 32 0t32 0"/></g>
</svg>`);

const sparkleDecor = (c: string, o = 0.5) =>
  svg(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="340" viewBox="0 0 300 340"><g fill="${c}" opacity="${o}">
<path d="M250 50c.8 6 3.2 9 9 10-5.8 1-8.2 4-9 10-.8-6-3.2-9-9-10 5.8-1 8.2-4 9-10z"/>
<path d="M60 190c.5 4 2 6 6 6.6-4 .6-5.5 2.6-6 6.6-.5-4-2-6-6-6.6 4-.6 5.5-2.6 6-6.6z"/>
<circle cx="180" cy="120" r="1.4"/><circle cx="30" cy="60" r="1"/><circle cx="220" cy="280" r="1.2"/><circle cx="120" cy="300" r="1"/>
<path d="M150 250c.5 4 2 6 6 6.6-4 .6-5.5 2.6-6 6.6-.5-4-2-6-6-6.6 4-.6 5.5-2.6 6-6.6z"/></g></svg>`);

const heartDecor = svg(`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="360" viewBox="0 0 320 360">
<g fill="none" stroke="#f2b6c6" stroke-width="1.5" opacity=".55">
<path d="M260 80c-5-7-16-2-10 7l10 10 10-10c6-9-5-14-10-7z"/><path d="M50 260c-4-6-13-2-8 6l8 8 8-8c5-8-4-12-8-6z"/></g>
<g fill="#f7c9d5" opacity=".35"><rect x="20" y="40" width="60" height="22" rx="3" transform="rotate(-8 50 50)"/><rect x="210" y="250" width="70" height="20" rx="3" transform="rotate(10 245 260)"/></g>
<g fill="#fbe3ea" opacity=".6"><circle cx="150" cy="170" r="2"/><circle cx="290" cy="320" r="2"/></g></svg>`);

const starDecor = svg(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" viewBox="0 0 300 300"><g fill="#fff">
<circle cx="20" cy="30" r=".8" opacity=".5"/><circle cx="120" cy="80" r="1" opacity=".35"/><circle cx="250" cy="40" r=".7" opacity=".5"/>
<circle cx="200" cy="160" r="1.1" opacity=".3"/><circle cx="60" cy="220" r=".8" opacity=".4"/><circle cx="280" cy="260" r=".9" opacity=".35"/>
<path d="M150 230c.4 3 1.6 4.6 4.6 5-3 .4-4.2 2-4.6 5-.4-3-1.6-4.6-4.6-5 3-.4 4.2-2 4.6-5z" opacity=".35"/></g></svg>`);

const SERIF = `"Cormorant Garamond", "Noto Serif CJK SC", "Source Han Serif SC", "Songti SC", serif`;

export const THEMES: Theme[] = [
  {
    id: 'lavender', name: '薰衣草奶', en: 'Lavender', dark: false,
    preview: { bg: '#f3f1f8', ai: '#ffffff', me: '#e3e1ef' },
    decor: sparkleDecor('#c9c3e0', 0.55),
    photo: 'bg/lavender.webp',
    veil: 'linear-gradient(180deg,rgba(243,241,248,.62) 0%,rgba(247,246,251,.50) 50%,rgba(252,251,253,.58) 100%)',
    glass: { '--g-me': 'rgba(214,210,236,.58)', '--g-lite-me': 'rgba(226,223,240,.92)', '--g-accent': 'radial-gradient(circle at 30% 22%, rgba(214,206,240,.9), rgba(154,145,198,.82))' },
    vars: {
      '--bg': 'linear-gradient(180deg,#f2f0f8 0%,#f7f6fb 45%,#fcfbfd 100%)', '--bg-solid': '#f4f2f8',
      '--surface': 'rgba(255,255,255,0.72)', '--surface-strong': '#ffffff', '--border': 'rgba(120,110,160,0.10)',
      '--text': '#4b4858', '--muted': '#a9a6b6', '--accent': '#9a91c6', '--accent-2': '#c9c1e8', '--accent-text': '#ffffff',
      '--bubble-ai': '#ffffff', '--bubble-ai-text': '#4a4856', '--bubble-me': '#e3e1ef', '--bubble-me-text': '#4e4b5e',
      '--spark': '#c4bde2', '--thought-text': '#b3afc3', '--card': 'rgba(255,255,255,0.86)',
      '--shadow': '0 6px 20px rgba(120,110,170,0.08)', '--progress': '#8e86b5', '--like': '#e8c45a',
    },
  },
  {
    id: 'clover', name: '鼠尾草', en: 'Clover', dark: false,
    preview: { bg: '#fbfcf8', ai: '#ffffff', me: '#dde6cf' },
    decor: cloverDecor,
    photo: 'bg/clover.webp',
    veil: 'linear-gradient(180deg,rgba(251,252,249,.60) 0%,rgba(247,249,243,.48) 50%,rgba(250,251,247,.58) 100%)',
    glass: { '--g-me': 'rgba(206,222,186,.60)', '--g-lite-me': 'rgba(221,230,207,.94)', '--g-accent': 'radial-gradient(circle at 30% 22%, rgba(214,228,198,.92), rgba(151,176,135,.85))' },
    vars: {
      '--bg': 'linear-gradient(180deg,#fbfcf9 0%,#f7f9f3 100%)', '--bg-solid': '#f9faf6',
      '--surface': 'rgba(255,255,255,0.75)', '--surface-strong': '#ffffff', '--border': 'rgba(120,140,110,0.12)',
      '--text': '#3f4239', '--muted': '#a3a89c', '--accent': '#97b087', '--accent-2': '#c9d8b8', '--accent-text': '#ffffff',
      '--bubble-ai': '#ffffff', '--bubble-ai-text': '#3d3d3d', '--bubble-me': '#dde6cf', '--bubble-me-text': '#3c3f37',
      '--spark': '#a7bb9a', '--thought-text': '#a5aa9e', '--card': 'rgba(255,255,255,0.9)',
      '--shadow': '0 6px 18px rgba(110,130,100,0.08)', '--progress': '#97b087', '--like': '#e8c45a',
    },
  },
  {
    id: 'peach', name: '蜜桃粉', en: 'Peach', dark: false,
    preview: { bg: '#fdf6f7', ai: '#ffffff', me: '#f6d9df' },
    decor: heartDecor,
    photo: 'bg/peach.webp',
    veil: 'linear-gradient(180deg,rgba(253,245,247,.58) 0%,rgba(255,250,251,.46) 50%,rgba(253,246,248,.56) 100%)',
    glass: { '--g-me': 'rgba(246,205,214,.60)', '--g-lite-me': 'rgba(246,217,223,.94)', '--g-accent': 'radial-gradient(circle at 30% 22%, rgba(250,214,222,.92), rgba(233,161,179,.85))' },
    vars: {
      '--bg': 'linear-gradient(180deg,#fdf5f7 0%,#fffafb 100%)', '--bg-solid': '#fdf6f8',
      '--surface': 'rgba(255,255,255,0.75)', '--surface-strong': '#ffffff', '--border': 'rgba(200,120,140,0.12)',
      '--text': '#5a4048', '--muted': '#c3a7ae', '--accent': '#e9a1b3', '--accent-2': '#f6c9d3', '--accent-text': '#ffffff',
      '--bubble-ai': '#ffffff', '--bubble-ai-text': '#4f4044', '--bubble-me': '#f6d9df', '--bubble-me-text': '#6b3a48',
      '--spark': '#eaa6b8', '--thought-text': '#c8b0b6', '--card': 'rgba(255,255,255,0.9)',
      '--shadow': '0 6px 18px rgba(220,140,160,0.10)', '--progress': '#e9a1b3', '--like': '#e9a1b3',
    },
  },
  {
    id: 'night', name: '夜色', en: 'Night', dark: true,
    preview: { bg: '#121212', ai: '#262626', me: '#2e2e2e' },
    decor: starDecor,
    photo: 'bg/night.webp',
    veil: 'linear-gradient(180deg,rgba(8,8,8,.55) 0%,rgba(10,10,10,.30) 55%,rgba(8,8,8,.25) 100%)',
    glass: { '--g-accent': 'radial-gradient(circle at 30% 22%, rgba(255,255,255,.34), rgba(255,255,255,.12))' },
    vars: {
      '--bg': 'radial-gradient(120% 70% at 50% 0%,#1c1c1e 0%,#111111 60%,#0b0b0b 100%)', '--bg-solid': '#121212',
      '--surface': 'rgba(30,30,32,0.72)', '--surface-strong': '#232325', '--border': 'rgba(255,255,255,0.16)',
      '--text': '#ededed', '--muted': '#8c8c8c', '--accent': '#d9d9d9', '--accent-2': '#8f8f8f', '--accent-text': '#111111',
      '--bubble-ai': '#262626', '--bubble-ai-text': '#f1f1f1', '--bubble-me': '#2f2f31', '--bubble-me-text': '#f1f1f1',
      '--spark': '#d8d8d8', '--thought-text': '#9a9a9a', '--card': 'rgba(20,20,20,0.75)',
      '--shadow': '0 6px 22px rgba(0,0,0,0.5)', '--progress': '#f2f2f2', '--like': '#e8c45a',
    },
  },
  {
    id: 'satin', name: '银缎', en: 'Satin', dark: false,
    preview: { bg: '#e8e8eb', ai: '#ffffff', me: '#f4f4f6' },
    photo: 'bg/satin.webp',
    veil: 'linear-gradient(180deg,rgba(242,242,244,.45),rgba(236,236,239,.30))',
    glass: { '--g-me': 'rgba(250,250,252,.48)', '--g-ai': 'rgba(255,255,255,.62)', '--g-accent': 'radial-gradient(circle at 30% 22%, rgba(190,190,198,.92), rgba(109,109,117,.85))' },
    vars: {
      '--bg': 'linear-gradient(160deg,#f2f2f4 0%,#e3e3e7 40%,#f4f4f6 70%,#dcdce1 100%)', '--bg-solid': '#ececef',
      '--surface': 'rgba(255,255,255,0.6)', '--surface-strong': '#fbfbfc', '--border': 'rgba(0,0,0,0.08)',
      '--text': '#2f2f33', '--muted': '#9a9aa2', '--accent': '#6d6d75', '--accent-2': '#b9b9c0', '--accent-text': '#ffffff',
      '--bubble-ai': 'rgba(255,255,255,0.92)', '--bubble-ai-text': '#2f2f33', '--bubble-me': 'rgba(250,250,252,0.7)', '--bubble-me-text': '#2f2f33',
      '--spark': '#8e8e96', '--thought-text': '#a1a1a8', '--card': 'rgba(255,255,255,0.8)',
      '--shadow': '0 4px 14px rgba(0,0,0,0.07)', '--progress': '#555', '--like': '#ef7fa0', '--bubble-radius': '8px',
    },
  },
  {
    id: 'scrapbook', name: '手账拼贴', en: 'Scrapbook', dark: false,
    preview: { bg: '#fbe9ee', ai: '#e3f1e0', me: '#fff6f8' },
    decor: heartDecor,
    photo: 'bg/scrapbook.webp',
    veil: 'linear-gradient(180deg,rgba(251,231,238,.62) 0%,rgba(253,241,244,.50) 50%,rgba(247,227,234,.58) 100%)',
    glass: { '--g-ai': 'linear-gradient(135deg, rgba(212,236,206,.62), rgba(246,251,244,.50))', '--g-ai-tail': 'rgba(214,237,208,.62)', '--g-me': 'rgba(255,246,249,.58)', '--g-lite-ai': 'rgba(227,241,224,.94)', '--g-lite-me': 'rgba(255,247,249,.95)', '--g-accent': 'radial-gradient(circle at 30% 22%, rgba(248,196,214,.92), rgba(236,143,174,.85))' },
    vars: {
      '--bg': 'linear-gradient(170deg,#fbe7ee 0%,#fdf1f4 50%,#f7e3ea 100%)', '--bg-solid': '#fbeaf0',
      '--surface': 'rgba(255,255,255,0.7)', '--surface-strong': '#ffffff', '--border': 'rgba(220,150,170,0.18)',
      '--text': '#5b4650', '--muted': '#d18aa1', '--accent': '#ec8fae', '--accent-2': '#bfe0b8', '--accent-text': '#ffffff',
      '--bubble-ai': 'linear-gradient(135deg,#dcefd8 0%,#f6fbf4 100%)', '--bubble-ai-solid': '#e3f1e0', '--bubble-ai-text': '#3f4a3e',
      '--bubble-me': '#fff7f9', '--bubble-me-text': '#6a4552',
      '--spark': '#ec8fae', '--thought-text': '#d3a5b4', '--card': 'rgba(255,255,255,0.88)',
      '--shadow': '0 6px 18px rgba(220,140,170,0.14)', '--progress': '#ec8fae', '--like': '#ec8fae',
    },
  },
  {
    id: 'vampire', name: '血色报纸', en: 'Vampire', dark: true,
    preview: { bg: '#1a0d0f', ai: '#5a1d24', me: '#2a1a1c' },
    photo: 'bg/vampire.webp',
    veil: 'linear-gradient(180deg,rgba(13,6,7,.55) 0%,rgba(26,12,14,.32) 55%,rgba(13,6,7,.40) 100%)',
    glass: { '--g-ai': 'rgba(120,24,36,.42)', '--g-me': 'rgba(52,26,30,.48)', '--g-fill': 'rgba(44,16,20,.40)', '--g-bar': 'rgba(36,12,16,.46)', '--g-thought': 'rgba(30,10,13,.36)', '--g-strong': 'rgba(28,9,12,.74)', '--g-rim-hi': 'rgba(255,190,190,.62)', '--g-rim-mid': 'rgba(255,170,170,.26)', '--g-rim-lo': 'rgba(255,150,150,.08)', '--g-rim-left': 'rgba(255,180,180,.30)', '--g-lite-ai': 'rgba(92,26,34,.92)', '--g-lite-me': 'rgba(46,24,27,.94)', '--g-lite-fill': 'rgba(36,14,18,.9)', '--g-accent': 'radial-gradient(circle at 30% 22%, rgba(240,120,132,.9), rgba(160,40,54,.85))' },
    vars: {
      '--bg': 'radial-gradient(100% 60% at 70% 20%,#3a1418 0%,#1a0c0e 55%,#0d0607 100%)', '--bg-solid': '#170a0c',
      '--surface': 'rgba(40,14,18,0.7)', '--surface-strong': '#2a1215', '--border': 'rgba(255,170,170,0.22)',
      '--text': '#f4e4e4', '--muted': '#b98a8d', '--accent': '#e0606e', '--accent-2': '#8a2b35', '--accent-text': '#ffffff',
      '--bubble-ai': 'rgba(110,26,36,0.62)', '--bubble-ai-solid': '#5a1d24', '--bubble-ai-text': '#fbeaea', '--bubble-me': 'rgba(40,22,24,0.85)', '--bubble-me-text': '#fbeaea',
      '--spark': '#e0606e', '--thought-text': '#c09a9c', '--card': 'rgba(30,10,13,0.8)',
      '--shadow': '0 6px 22px rgba(0,0,0,0.5)', '--progress': '#e0606e', '--like': '#e8c45a',
    },
  },
  {
    id: 'mint', name: '薄荷', en: 'Mint', dark: false,
    preview: { bg: '#eef8f4', ai: '#ffffff', me: '#cfeee2' },
    decor: sparkleDecor('#9fd8c2', 0.45),
    photo: 'bg/mint.webp',
    veil: 'linear-gradient(180deg,rgba(234,247,242,.52) 0%,rgba(246,251,249,.40) 50%,rgba(240,249,245,.5) 100%)',
    glass: { '--g-me': 'rgba(190,232,214,.60)', '--g-lite-me': 'rgba(207,238,226,.94)', '--g-accent': 'radial-gradient(circle at 30% 22%, rgba(186,236,218,.92), rgba(95,195,161,.85))' },
    vars: {
      '--bg': 'linear-gradient(180deg,#eaf7f2 0%,#f6fbf9 100%)', '--bg-solid': '#eef8f4',
      '--surface': 'rgba(255,255,255,0.75)', '--surface-strong': '#ffffff', '--border': 'rgba(80,160,130,0.14)',
      '--text': '#324a43', '--muted': '#93b3a9', '--accent': '#5fc3a1', '--accent-2': '#aee5d2', '--accent-text': '#ffffff',
      '--bubble-ai': '#ffffff', '--bubble-ai-text': '#324a43', '--bubble-me': '#cfeee2', '--bubble-me-text': '#285044',
      '--spark': '#7fcfb3', '--thought-text': '#9fbcb3', '--card': 'rgba(255,255,255,0.9)',
      '--shadow': '0 6px 18px rgba(80,160,130,0.1)', '--progress': '#5fc3a1', '--like': '#e8c45a',
    },
  },
  {
    id: 'ocean', name: '深海', en: 'Ocean', dark: true,
    preview: { bg: '#0b2a40', ai: '#13405c', me: '#1f6f8f' },
    decor: starDecor,
    photo: 'bg/ocean.webp',
    veil: 'linear-gradient(180deg,rgba(4,26,42,.25) 0%,rgba(6,30,48,.20) 50%,rgba(4,22,36,.35) 100%)',
    glass: { '--g-ai': 'rgba(160,220,255,.12)', '--g-me': 'rgba(40,140,180,.42)', '--g-fill': 'rgba(20,70,100,.26)', '--g-bar': 'rgba(10,50,76,.36)', '--g-thought': 'rgba(10,46,70,.26)', '--g-strong': 'rgba(6,36,58,.74)', '--g-rim-hi': 'rgba(200,240,255,.62)', '--g-rim-mid': 'rgba(170,225,255,.24)', '--g-rim-lo': 'rgba(160,220,255,.08)', '--g-rim-left': 'rgba(190,235,255,.30)', '--g-lite-ai': 'rgba(26,72,100,.92)', '--g-lite-me': 'rgba(31,111,143,.94)', '--g-lite-fill': 'rgba(12,52,78,.9)', '--g-accent': 'radial-gradient(circle at 30% 22%, rgba(140,236,250,.85), rgba(40,170,200,.8))' },
    vars: {
      '--bg': 'linear-gradient(175deg,#06243a 0%,#0b3a5a 60%,#0a4c60 100%)', '--bg-solid': '#0a2e46',
      '--surface': 'rgba(10,40,60,0.6)', '--surface-strong': '#0f3a55', '--border': 'rgba(160,220,255,0.16)',
      '--text': '#e2f4ff', '--muted': '#7fb0c9', '--accent': '#4fd1e8', '--accent-2': '#7c9cff', '--accent-text': '#05222f',
      '--bubble-ai': 'rgba(255,255,255,0.1)', '--bubble-ai-solid': '#1a4864', '--bubble-ai-text': '#e2f4ff', '--bubble-me': '#1f6f8f', '--bubble-me-text': '#ffffff',
      '--spark': '#4fd1e8', '--thought-text': '#86b6cc', '--card': 'rgba(6,36,58,0.75)',
      '--shadow': '0 6px 24px rgba(0,0,0,0.35)', '--progress': '#4fd1e8', '--like': '#ffd166',
    },
  },
  {
    id: 'pixel', name: '像素复古', en: 'Pixel', dark: true,
    preview: { bg: '#2b2340', ai: '#fef6e4', me: '#f4d35e' },
    glass: { '--g-blur': '3px', '--g-blur-sm': '2px', '--g-blur-lg': '4px', '--g-ai': 'rgba(254,246,228,.84)', '--g-me': 'rgba(244,211,94,.86)', '--g-fill': 'rgba(58,48,88,.72)', '--g-bar': 'rgba(58,48,88,.8)', '--g-thought': 'rgba(58,48,88,.6)', '--g-strong': 'rgba(43,35,64,.92)', '--g-rim-w': '2px', '--g-rim-hi': 'rgba(255,255,255,.75)', '--g-rim-mid': 'rgba(255,255,255,.75)', '--g-rim-lo': 'rgba(0,0,0,.35)', '--g-rim-bot': 'rgba(0,0,0,.45)', '--g-rim-left': 'rgba(255,255,255,.5)', '--g-sheen': 'linear-gradient(transparent, transparent)', '--g-specular': 'linear-gradient(transparent, transparent)', '--g-inner': '0 0 0 0 transparent', '--g-glow': '0 0 0 0 transparent', '--g-shadow': '4px 4px 0 rgba(0,0,0,.45)', '--g-shadow-sm': '3px 3px 0 rgba(0,0,0,.45)', '--g-lite-ai': '#fef6e4', '--g-lite-me': '#f4d35e', '--g-lite-fill': '#3a3058', '--g-accent': 'linear-gradient(#f4d35e, #ee964b)' },
    vars: {
      '--bg': 'repeating-linear-gradient(0deg,#2b2340 0 4px,#2f2746 4px 8px)', '--bg-solid': '#2b2340',
      '--surface': '#3a3058', '--surface-strong': '#3a3058', '--border': '#f4d35e',
      '--text': '#fef6e4', '--muted': '#b8a9d9', '--accent': '#f4d35e', '--accent-2': '#ee964b', '--accent-text': '#2b2340',
      '--bubble-ai': '#fef6e4', '--bubble-ai-text': '#2b2340', '--bubble-me': '#f4d35e', '--bubble-me-text': '#2b2340',
      '--spark': '#f4d35e', '--thought-text': '#b8a9d9', '--card': '#3a3058',
      '--shadow': '4px 4px 0 rgba(0,0,0,0.45)', '--progress': '#f4d35e', '--like': '#ee964b',
      '--font': `"Courier New", "Noto Sans Mono CJK SC", monospace`, '--blur': '0px', '--bubble-radius': '4px', '--radius-scale': '0.25',
    },
  },
  {
    id: 'paper', name: '纸笺', en: 'Paper', dark: false,
    preview: { bg: '#f4ecdc', ai: '#fffaf0', me: '#e9d8b8' },
    glass: { '--g-ai': 'rgba(255,250,240,.58)', '--g-me': 'rgba(233,216,184,.62)', '--g-fill': 'rgba(255,252,245,.50)', '--g-bar': 'rgba(255,250,240,.60)', '--g-thought': 'rgba(255,250,240,.40)', '--g-strong': 'rgba(255,250,240,.82)', '--g-rim-hi': 'rgba(255,255,250,.95)', '--g-rim-mid': 'rgba(255,250,240,.55)', '--g-rim-lo': 'rgba(160,130,90,.14)', '--g-shadow': '0 6px 20px rgba(120,90,50,.12)', '--g-shadow-sm': '0 3px 12px rgba(120,90,50,.10)', '--g-lite-ai': 'rgba(255,250,240,.95)', '--g-lite-me': 'rgba(233,216,184,.95)', '--g-lite-fill': 'rgba(255,250,240,.92)', '--g-accent': 'radial-gradient(circle at 30% 22%, rgba(226,160,110,.92), rgba(196,115,63,.86))' },
    vars: {
      '--bg': 'radial-gradient(circle at 20% 10%,#fbf7ee 0%,#f3ebdb 60%,#ede2cc 100%)', '--bg-solid': '#f4ecdc',
      '--surface': 'rgba(255,252,245,0.85)', '--surface-strong': '#fffaf0', '--border': '#e2d5bb',
      '--text': '#4b3f30', '--muted': '#a08f74', '--accent': '#c4733f', '--accent-2': '#8a9a5b', '--accent-text': '#ffffff',
      '--bubble-ai': '#fffaf0', '--bubble-ai-text': '#4b3f30', '--bubble-me': '#e9d8b8', '--bubble-me-text': '#4b3f30',
      '--spark': '#c4733f', '--thought-text': '#a99a80', '--card': 'rgba(255,250,240,0.9)',
      '--shadow': '0 2px 10px rgba(120,90,50,0.12)', '--progress': '#c4733f', '--like': '#c4733f',
      '--font': `"Noto Serif CJK SC", "Songti SC", "Source Han Serif SC", serif`, '--blur': '0px',
    },
  },
  {
    id: 'classic', name: '经典绿', en: 'Classic', dark: false,
    preview: { bg: '#ededed', ai: '#ffffff', me: '#95ec69' },
    glass: { '--g-ai': 'rgba(255,255,255,.72)', '--g-me': 'rgba(149,236,105,.78)', '--g-fill': 'rgba(255,255,255,.58)', '--g-bar': 'rgba(247,247,247,.72)', '--g-thought': 'rgba(255,255,255,.5)', '--g-strong': 'rgba(255,255,255,.86)', '--g-glow': '0 0 0 0 transparent', '--g-shadow': '0 2px 10px rgba(0,0,0,.06)', '--g-shadow-sm': '0 1px 6px rgba(0,0,0,.05)', '--g-lite-ai': '#ffffff', '--g-lite-me': '#95ec69', '--g-lite-fill': 'rgba(255,255,255,.95)', '--g-accent': 'radial-gradient(circle at 30% 22%, rgba(80,220,140,.95), rgba(7,193,96,.9))' },
    vars: {
      '--bg': '#ededed', '--bg-solid': '#ededed',
      '--surface': 'rgba(247,247,247,0.9)', '--surface-strong': '#ffffff', '--border': 'rgba(0,0,0,0.07)',
      '--text': '#191919', '--muted': '#999999', '--accent': '#07c160', '--accent-2': '#95ec69', '--accent-text': '#ffffff',
      '--bubble-ai': '#ffffff', '--bubble-ai-text': '#191919', '--bubble-me': '#95ec69', '--bubble-me-text': '#191919',
      '--spark': '#07c160', '--thought-text': '#999', '--card': 'rgba(255,255,255,0.95)',
      '--shadow': 'none', '--progress': '#07c160', '--like': '#fa5151', '--bubble-radius': '6px',
    },
  },
];

const BASE: Record<string, string> = {
  '--font': `"Quicksand", -apple-system, "PingFang SC", "HarmonyOS Sans SC", "MiSans", "Noto Sans CJK SC", "Microsoft YaHei", system-ui, sans-serif`,
  '--serif': SERIF,
  '--script': `"Great Vibes", "Cormorant Garamond", cursive`,
  '--hand': `"Caveat", "Quicksand", cursive`,
  '--blur': '18px',
  '--bubble-radius': '24px',
  '--radius-scale': '1',
};

const noise = (rgb: string, a: number) =>
  svg(`<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 ${rgb} 0 0 0 0 ${rgb} 0 0 0 0 ${rgb} 0 0 0 ${a} 0"/></filter><rect width="160" height="160" filter="url(#n)"/></svg>`);

/** 浅色主题的玻璃：奶白磨砂、白色边缘光（上缘近乎纯白，向下衰减到 ~18%）、白色外柔光 */
const GLASS_LIGHT: Record<string, string> = {
  '--g-blur': '20px', '--g-blur-sm': '12px', '--g-blur-lg': '28px', '--g-sat': '180%',
  '--g-fill': 'rgba(255,255,255,.46)', '--g-ai': 'rgba(255,255,255,.66)', '--g-me': 'rgba(230,228,240,.62)',
  '--g-bar': 'rgba(255,255,255,.56)', '--g-thought': 'rgba(255,255,255,.40)', '--g-strong': 'rgba(255,255,255,.72)',
  '--g-rim-w': '1px', '--g-rim-hi': 'rgba(255,255,255,1)', '--g-rim-mid': 'rgba(255,255,255,.62)', '--g-rim-lo': 'rgba(255,255,255,.22)', '--g-rim-bot': 'rgba(255,255,255,.34)', '--g-rim-left': 'rgba(255,255,255,.55)',
  '--g-inner': 'inset 0 1px 1px rgba(255,255,255,.55), inset 0 0 14px rgba(255,255,255,.32)',
  '--g-glow': '0 0 0 .5px rgba(255,255,255,.7), 0 0 16px rgba(70,60,110,.07)',
  '--g-shadow': '0 10px 28px rgba(70,60,100,.10)', '--g-shadow-sm': '0 5px 16px rgba(70,60,100,.07)',
  '--g-sheen': 'linear-gradient(168deg, rgba(255,255,255,.42) 0%, rgba(255,255,255,.10) 34%, rgba(255,255,255,0) 58%, rgba(255,255,255,.06) 100%)',
  '--g-specular': 'radial-gradient(120% 60% at 18% -10%, rgba(255,255,255,.55) 0%, rgba(255,255,255,0) 55%)',
  '--g-grain': noise('0', 0.035),
  '--g-accent': 'radial-gradient(circle at 30% 22%, var(--accent-2), var(--accent))',
  '--g-lite-ai': 'rgba(255,255,255,.90)', '--g-lite-me': 'rgba(228,226,240,.94)', '--g-lite-fill': 'rgba(255,255,255,.86)',
  '--g-solid-ai': 'var(--bubble-ai-solid)', '--g-solid-me': 'var(--bubble-me)', '--g-solid-fill': 'var(--surface-strong)',
};
/** 深色主题的玻璃：烟熏深色磨砂、浅色细边缘光（顶部 ~60% 白，向下衰减到 ~7%）、极淡白色外柔光 */
const GLASS_DARK: Record<string, string> = {
  ...GLASS_LIGHT,
  '--g-sat': '140%',
  '--g-fill': 'rgba(40,40,44,.34)', '--g-ai': 'rgba(58,58,62,.40)', '--g-me': 'rgba(78,78,82,.40)',
  '--g-bar': 'rgba(24,24,26,.42)', '--g-thought': 'rgba(18,18,20,.30)', '--g-strong': 'rgba(22,22,24,.72)',
  '--g-rim-hi': 'rgba(255,255,255,.44)', '--g-rim-mid': 'rgba(255,255,255,.27)', '--g-rim-lo': 'rgba(255,255,255,.16)', '--g-rim-bot': 'rgba(255,255,255,.22)', '--g-rim-left': 'rgba(255,255,255,.22)',
  '--g-inner': 'inset 0 1px 0 rgba(255,255,255,.08), inset 0 0 18px rgba(255,255,255,.045)',
  '--g-glow': '0 0 0 .5px rgba(255,255,255,.05), 0 0 14px rgba(255,255,255,.07)',
  '--g-shadow': '0 14px 34px rgba(0,0,0,.50)', '--g-shadow-sm': '0 6px 18px rgba(0,0,0,.38)',
  '--g-sheen': 'linear-gradient(168deg, rgba(255,255,255,.09) 0%, rgba(255,255,255,.02) 36%, rgba(255,255,255,0) 60%)',
  '--g-specular': 'radial-gradient(120% 60% at 18% -10%, rgba(255,255,255,.10) 0%, rgba(255,255,255,0) 55%)',
  '--g-grain': noise('1', 0.04),
  '--g-lite-ai': 'rgba(44,44,48,.92)', '--g-lite-me': 'rgba(58,58,62,.94)', '--g-lite-fill': 'rgba(30,30,32,.9)',
};

export function getTheme(id: string): Theme {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}

let lastBarStyle = '';
let customBgDark: boolean | null = null;
/** 自定义相册背景的明暗由亮度图算出后回填 */
export function setCustomBgDark(d: boolean) {
  customBgDark = d;
}

export function applyTheme(id: string) {
  const t = getTheme(id);
  const root = document.documentElement;
  const st = useSettings.getState();
  const src = bgSource(st.bgId, st.bgImage);
  const bg = st.bgId && st.bgId !== CUSTOM_BG_ID ? getBg(st.bgId) : undefined;
  const bgDark = src ? (bg ? bg.dark : customBgDark ?? t.dark) : t.dark;
  // 全局背景（与主题独立）：照片/渐变 + 暗化；否则用主题自己的照片场景
  const scene = src
    ? `linear-gradient(rgba(0,0,0,${st.bgDim}), rgba(0,0,0,${st.bgDim})), ${src} center / cover no-repeat, ${t.vars['--bg-solid']}`
    : t.photo
      ? `${t.veil ?? 'linear-gradient(transparent,transparent)'}, url("${new URL(t.photo, document.baseURI).href}") center / cover no-repeat, ${t.vars['--bg']}`
      : t.vars['--bg'];
  const themeGlass: Record<string, string> = { ...(t.dark ? GLASS_DARK : GLASS_LIGHT), ...(t.glass ?? {}) };
  const vars: Record<string, string> = {
    ...BASE,
    '--bubble-ai-solid': t.vars['--bubble-ai'],
    ...themeGlass,
    ...t.vars,
    ...deriveGlassVars(themeGlass, st.glassTune ?? DEFAULT_TUNE, { dark: t.dark, customBg: !!src, bgDark }),
    '--decor': t.decor ?? 'none',
    '--scene': scene,
  };
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  root.dataset.theme = t.id;
  root.dataset.dark = String(t.dark);
  root.dataset.photo = String(!!t.photo || !!src);
  root.dataset.bgTone = bgDark ? 'dark' : 'light';
  // 透光很低时玻璃几乎全透明：深色背景上的文字要跟着变浅（v1.3 审查修复）
  root.dataset.glassClear = String((st.glassTune ?? DEFAULT_TUNE).tint < 30);
  root.style.colorScheme = t.dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', t.vars['--bg-solid']);
  // 状态栏透明（edge-to-edge），只切换图标深浅：背景暗 → 浅色图标
  const barStyle = (src ? bgDark : t.dark) ? SystemBarsStyle.Dark : SystemBarsStyle.Light;
  if (Capacitor.isNativePlatform() && barStyle !== lastBarStyle) {
    lastBarStyle = barStyle;
    void SystemBars.setStyle({ style: barStyle }).catch(() => {});
  }
}

/**
 * 主题切换：参考视频 93210 是整屏交叉淡化（约 350ms）。
 * 优先使用 View Transitions API（Android WebView 111+），否则退化为背景层淡化。
 */
export function switchTheme(id: string, apply: () => void, origin?: { x: number; y: number }) {
  const doc = document as any;
  const root = document.documentElement;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (typeof doc.startViewTransition === 'function' && !reduced) {
    // Telegram 式：从点击位置圆形展开新主题（轻量档仍用交叉淡化）
    const reveal = !!origin && root.dataset.glass !== 'lite';
    if (reveal && origin) {
      const r = Math.hypot(Math.max(origin.x, innerWidth - origin.x), Math.max(origin.y, innerHeight - origin.y));
      root.style.setProperty('--vt-x', `${origin.x}px`);
      root.style.setProperty('--vt-y', `${origin.y}px`);
      root.style.setProperty('--vt-r', `${Math.ceil(r)}px`);
    }
    root.classList.toggle('vt-reveal', reveal);
    const vt = doc.startViewTransition(() => {
      apply();
      applyTheme(id);
    });
    vt.finished?.finally?.(() => root.classList.remove('vt-reveal'));
  } else {
    apply();
    applyTheme(id);
  }
}
