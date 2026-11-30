/**
 * 内置表情包（v1.3）：
 *  - 「团子」萌贴：程序生成的动态 SVG（SMIL 动画，<img> 里也会动，体积每张约 1KB）
 *  - emoji：常用 emoji，带标签可搜索
 * 颜文字沿用 lib/kaomoji.ts。
 */
import type { Sticker } from '../types';

const svgUrl = (s: string) => `data:image/svg+xml;utf8,${encodeURIComponent(s)}`;

interface Mood {
  name: string;
  tags: string[];
  body: string;
  anim: string;
  extra?: string;
  color?: string;
}

const eyes = {
  happy: '<path d="M44 58q6-7 12 0M72 58q6-7 12 0" stroke="#4a3b47" stroke-width="3.5" fill="none" stroke-linecap="round"/>',
  dot: '<circle cx="50" cy="58" r="4.5" fill="#4a3b47"/><circle cx="78" cy="58" r="4.5" fill="#4a3b47"/>',
  cry: '<path d="M43 56q7 4 13 0M71 56q7 4 13 0" stroke="#4a3b47" stroke-width="3.5" fill="none" stroke-linecap="round"/>',
  angry: '<path d="M42 50l14 6M86 50l-14 6" stroke="#4a3b47" stroke-width="3.5" stroke-linecap="round"/><circle cx="50" cy="61" r="4" fill="#4a3b47"/><circle cx="78" cy="61" r="4" fill="#4a3b47"/>',
  shock: '<circle cx="50" cy="57" r="6" fill="#fff" stroke="#4a3b47" stroke-width="3"/><circle cx="78" cy="57" r="6" fill="#fff" stroke="#4a3b47" stroke-width="3"/>',
  sleep: '<path d="M43 59q7 3 13 0M71 59q7 3 13 0" stroke="#4a3b47" stroke-width="3.5" fill="none" stroke-linecap="round"/>',
  wink: '<path d="M44 58q6-7 12 0" stroke="#4a3b47" stroke-width="3.5" fill="none" stroke-linecap="round"/><circle cx="78" cy="58" r="4.5" fill="#4a3b47"/>',
};
const mouth = {
  smile: '<path d="M58 70q6 6 12 0" stroke="#4a3b47" stroke-width="3" fill="none" stroke-linecap="round"/>',
  open: '<ellipse cx="64" cy="73" rx="6" ry="5" fill="#c9566e"/>',
  flat: '<path d="M58 72h12" stroke="#4a3b47" stroke-width="3" stroke-linecap="round"/>',
  o: '<circle cx="64" cy="74" r="4" fill="none" stroke="#4a3b47" stroke-width="3"/>',
  cat: '<path d="M57 70q3.5 4 7 0q3.5 4 7 0" stroke="#4a3b47" stroke-width="3" fill="none" stroke-linecap="round"/>',
};
const blush = '<ellipse cx="40" cy="68" rx="7" ry="4" fill="#ff9fb4" opacity=".7"/><ellipse cx="88" cy="68" rx="7" ry="4" fill="#ff9fb4" opacity=".7"/>';

const MOODS: Mood[] = [
  { name: '开心', tags: ['开心', '高兴', '哈哈', 'happy'], body: eyes.happy + mouth.open + blush, anim: '<animateTransform attributeName="transform" type="translate" values="0 0;0 -7;0 0" dur=".7s" repeatCount="indefinite"/>' },
  { name: '害羞', tags: ['害羞', '脸红', '羞'], body: eyes.happy + mouth.cat + '<ellipse cx="40" cy="68" rx="9" ry="5" fill="#ff8fa8"><animate attributeName="opacity" values=".4;1;.4" dur="1.2s" repeatCount="indefinite"/></ellipse><ellipse cx="88" cy="68" rx="9" ry="5" fill="#ff8fa8"><animate attributeName="opacity" values=".4;1;.4" dur="1.2s" repeatCount="indefinite"/></ellipse>', anim: '' },
  { name: '哭哭', tags: ['哭', '难过', '委屈', '伤心'], body: eyes.cry + mouth.o + '<path d="M48 62q-3 8 0 12q3-4 0-12z" fill="#7cc6f2"><animateTransform attributeName="transform" type="translate" values="0 0;0 10" dur=".9s" repeatCount="indefinite"/><animate attributeName="opacity" values="1;0" dur=".9s" repeatCount="indefinite"/></path><path d="M80 62q-3 8 0 12q3-4 0-12z" fill="#7cc6f2"><animateTransform attributeName="transform" type="translate" values="0 0;0 10" dur=".9s" begin=".4s" repeatCount="indefinite"/><animate attributeName="opacity" values="1;0" dur=".9s" begin=".4s" repeatCount="indefinite"/></path>', anim: '', color: '#e6ecff' },
  { name: '生气', tags: ['生气', '哼', '气', '愤怒'], body: eyes.angry + mouth.flat + '<path d="M98 30l6-6M104 36l8-2M96 22l2-8" stroke="#e5546f" stroke-width="3" stroke-linecap="round"/>', anim: '<animateTransform attributeName="transform" type="translate" values="0 0;-3 0;3 0;0 0" dur=".25s" repeatCount="indefinite"/>', color: '#ffd9d9' },
  { name: '爱你', tags: ['爱你', '喜欢', '比心', 'love', '亲亲'], body: eyes.happy + mouth.cat + blush + '<path d="M64 26c-4-6-13-3-10 4l10 9 10-9c3-7-6-10-10-4z" fill="#ff6b8b"><animateTransform attributeName="transform" type="scale" values="1;1.15;1" dur=".6s" repeatCount="indefinite" additive="sum"/></path>', anim: '' },
  { name: '晚安', tags: ['晚安', '困', '睡觉', '睡了'], body: eyes.sleep + mouth.o + '<text x="92" y="36" font-size="16" font-family="sans-serif" fill="#8e86b5" font-weight="700">z<animate attributeName="y" values="40;24;40" dur="2s" repeatCount="indefinite"/><animate attributeName="opacity" values="0;1;0" dur="2s" repeatCount="indefinite"/></text><text x="102" y="24" font-size="12" font-family="sans-serif" fill="#8e86b5" font-weight="700">z<animate attributeName="opacity" values="1;0;1" dur="2s" repeatCount="indefinite"/></text>', anim: '', color: '#ece7ff' },
  { name: '疑惑', tags: ['疑惑', '问号', '啊？', '不懂'], body: eyes.dot + mouth.flat + '<text x="92" y="38" font-size="26" font-family="sans-serif" fill="#9a91c6" font-weight="800">?<animateTransform attributeName="transform" type="rotate" values="-12 100 30;12 100 30;-12 100 30" dur="1.2s" repeatCount="indefinite"/></text>', anim: '' },
  { name: '震惊', tags: ['震惊', '啊', '惊', '吓'], body: eyes.shock + mouth.o + '<path d="M30 30l-6-6M28 40l-8 0" stroke="#4a3b47" stroke-width="3" stroke-linecap="round"/>', anim: '<animateTransform attributeName="transform" type="scale" values="1;1.06;1" dur=".35s" repeatCount="indefinite" additive="sum"/>', color: '#fff6c9' },
  { name: '摸摸', tags: ['摸摸', '安慰', '乖', '抱抱'], body: eyes.happy + mouth.smile + blush + '<g><animateTransform attributeName="transform" type="translate" values="-6 0;6 0;-6 0" dur="1s" repeatCount="indefinite"/><ellipse cx="64" cy="22" rx="16" ry="9" fill="#ffd9b8" stroke="#4a3b47" stroke-width="2.5"/></g>', anim: '' },
  { name: '贴贴', tags: ['贴贴', '蹭蹭', '靠靠', '黏'], body: eyes.happy + mouth.cat + blush, anim: '<animateTransform attributeName="transform" type="rotate" values="-8 64 100;8 64 100;-8 64 100" dur="1s" repeatCount="indefinite"/>', color: '#ffe6ef' },
  { name: '冲鸭', tags: ['冲', '加油', '冲鸭', '奋斗'], body: eyes.angry + mouth.open + '<path d="M14 60h14M10 72h16M16 84h12" stroke="#9a91c6" stroke-width="3" stroke-linecap="round"><animate attributeName="opacity" values="1;.2;1" dur=".4s" repeatCount="indefinite"/></path>', anim: '<animateTransform attributeName="transform" type="translate" values="0 0;4 0;0 0" dur=".3s" repeatCount="indefinite"/>' },
  { name: '吃瓜', tags: ['吃瓜', '围观', '看戏'], body: eyes.dot + mouth.smile + '<g><animateTransform attributeName="transform" type="rotate" values="0 64 96;-10 64 96;0 64 96" dur=".8s" repeatCount="indefinite"/><path d="M44 86a20 20 0 0 0 40 0z" fill="#ff6b6b" stroke="#2f9e44" stroke-width="5"/><circle cx="58" cy="92" r="1.6" fill="#333"/><circle cx="70" cy="92" r="1.6" fill="#333"/></g>', anim: '' },
  { name: '眨眼', tags: ['眨眼', 'wink', '嘿嘿', '调皮'], body: eyes.wink + mouth.cat + blush, anim: '<animateTransform attributeName="transform" type="rotate" values="0 64 100;-5 64 100;0 64 100" dur="1.4s" repeatCount="indefinite"/>' },
  { name: '哼唧', tags: ['哼', '傲娇', '不理你'], body: eyes.sleep + mouth.flat + blush, anim: '<animateTransform attributeName="transform" type="rotate" values="0 64 100;6 64 100;0 64 100" dur="1.6s" repeatCount="indefinite"/>', color: '#e8f7ef' },
];

function mochi(m: Mood): string {
  const fill = m.color ?? '#fff3f6';
  return svgUrl(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128"><g>${m.anim}<ellipse cx="64" cy="110" rx="34" ry="6" fill="#000" opacity=".08"/><path d="M20 78c0-30 18-48 44-48s44 18 44 48c0 20-18 30-44 30S20 98 20 78z" fill="${fill}" stroke="#4a3b47" stroke-width="3"/>${m.body}</g>${m.extra ?? ''}</svg>`,
  );
}

export const BUILTIN_PACK = '团子';

let cachedStickers: Sticker[] | null = null;
export function builtinStickers(): Sticker[] {
  if (cachedStickers) return cachedStickers;
  cachedStickers = MOODS.map((m, i) => ({ id: `builtin_${i}`, name: m.name, image: mochi(m), createdAt: 0, pack: BUILTIN_PACK, tags: m.tags }));
  return cachedStickers;
}

export interface EmojiItem {
  e: string;
  tags: string;
}

export const EMOJIS: EmojiItem[] = [
  ['😀', '笑 开心'], ['😂', '笑哭 哈哈'], ['🥹', '感动 泪目'], ['😊', '微笑 害羞'], ['😍', '喜欢 爱'], ['🥰', '爱 幸福'], ['😘', '亲亲 么么'], ['😜', '调皮'],
  ['🤔', '思考 想'], ['🙄', '白眼 无语'], ['😴', '困 睡'], ['😭', '大哭 难过'], ['😤', '生气 哼'], ['😡', '愤怒'], ['🥺', '可怜 求求'], ['😳', '害羞 震惊'],
  ['🤗', '抱抱'], ['🙃', '倒脸 无奈'], ['😎', '酷'], ['🤤', '馋 流口水'], ['🤯', '炸裂 震惊'], ['🥱', '打哈欠 困'], ['😇', '天使 乖'], ['🤭', '偷笑'],
  ['❤️', '爱心 喜欢'], ['💔', '心碎'], ['✨', '闪闪 星星'], ['🔥', '火 厉害'], ['💯', '满分'], ['👍', '赞 好'], ['👌', '好的 ok'], ['🙏', '拜托 谢谢'],
  ['👏', '鼓掌'], ['💪', '加油'], ['🎉', '庆祝'], ['🌙', '晚安 月亮'], ['☀️', '早安 太阳'], ['☕', '咖啡'], ['🍰', '蛋糕 甜'], ['🍉', '西瓜 吃瓜'],
  ['🐱', '猫'], ['🐶', '狗'], ['🐰', '兔'], ['🦀', '螃蟹'], ['🌸', '花 樱花'], ['🌧️', '下雨'], ['🎧', '听歌 音乐'], ['📚', '学习 书'],
].map(([e, tags]) => ({ e, tags }));

/** 单个 emoji（可带变体选择符）→ 作为大号表情发送 */
export function isSingleEmoji(text: string): boolean {
  const t = text.trim();
  if (!t || t.length > 8) return false;
  const seg = typeof Intl !== 'undefined' && (Intl as any).Segmenter ? [...new (Intl as any).Segmenter('zh', { granularity: 'grapheme' }).segment(t)].length : [...t].length;
  return seg <= 3 && /\p{Extended_Pictographic}/u.test(t) && !/[\p{L}\p{N}]/u.test(t.replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, ''));
}

/** 按标签/名字搜索 */
export function matchSticker(s: Sticker, q: string): boolean {
  const k = q.trim().toLowerCase();
  if (!k) return true;
  return s.name.toLowerCase().includes(k) || (s.tags ?? []).some((t) => t.toLowerCase().includes(k)) || (s.pack ?? '').toLowerCase().includes(k);
}
