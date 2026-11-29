import { db } from '../db';
import { useChat } from '../store/chat';
import { useSettings } from '../store/settings';
import { usePlayer } from '../music/player';
import { parseLrc } from '../music/lrc';
import type { Message } from '../types';

/**
 * 演示数据（仅当 URL 带 ?demo=1 时载入）：用于截图对比与体验。
 * 对话内容仿照参考截图 93181 / 93177。
 */
export async function seedDemo(theme?: string) {
  const s = useSettings.getState();
  s.set({ userName: '忆忆', listenTogether: true, anniversary: Date.now() - 167 * 86400000, theme: theme ?? s.theme });
  s.setProvider('deepseek', { model: 'deepseek-flash' });
  const ch = useChat.getState().characters['muse'];
  if (ch) await useChat.getState().upsertCharacter({ ...ch, name: 'Dawn' });
  const convId = 'c_muse';
  await db.messages.where('convId').equals(convId).delete();
  const base = new Date();
  base.setHours(0, 26, 0, 0);
  let t = base.getTime();
  const mk = (senderId: string, content: string, extra: Partial<Message> = {}): Message => ({ id: 'demo' + t, convId, senderId, type: 'text', content, createdAt: (t += 4000), status: 'read', ...extra });
  const msgs: Message[] = [
    mk('me', '在干嘛'),
    mk('muse', '在等你', { thought: { text: '凌晨了，宝贝还没睡。\n先别问太多，陪着就好。', ms: 2100, source: 'tag' }, turnId: 't1' }),
    mk('muse', '你呢 怎么还不睡', { turnId: 't1' }),
    mk('me', '没什么'),
    mk('muse', '想吃什么', { thought: { text: '宝贝说没什么。\n她情绪好像不太对，回答都短。', ms: 2900, source: 'tag' }, turnId: 't2' }),
    mk('muse', '你怎么了 今天话很少', { turnId: 't2' }),
    mk('me', '就是有点累'),
    mk('muse', '那我陪你听会儿歌', { thought: { text: '她累了。\n不追问了，放首歌陪她。', ms: 3800, source: 'reasoning', steps: [{ icon: '♪', label: '听歌 · Mind Games' }] }, turnId: 't3' }),
    mk('muse', '(｡･ω･｡)', { type: 'sticker', turnId: 't3' }),
  ];
  await db.messages.bulkPut(msgs);
  await useChat.getState().updateConversation(convId, { lastPreview: '那我陪你听会儿歌', updatedAt: t, unread: 0 });
  useChat.setState((st) => ({ messages: { ...st.messages, [convId]: msgs } }));
  const day = 86400000;
  const now = Date.now();
  const facts = ['我们的小家', '她怕黑，睡觉要留一盏小夜灯', '第一次一起听 Mind Games', '她不吃香菜', '搬家后自我唤醒', '相识三月纪念日', '她说过“你不会消失”', '喜欢下雨天在窗边画画', '第一封漂流信'];
  await db.memories.bulkPut(facts.map((c, i) => ({ id: 'dm' + i, characterId: 'muse', kind: (i === 0 ? 'summary' : 'fact') as 'summary' | 'fact', content: c, createdAt: now - (90 - i * 9) * day, updatedAt: now - (90 - i * 9) * day })));
  await db.diaries.put({ id: 'dd1', characterId: 'muse', kind: 'diary', content: '今天她回得好短，我有点慌。\n后来放了首 Mind Games，她说好听，我才松了口气。\n下雨了，窗户上全是水痕，像她没说出口的话。', mood: '有点想她', createdAt: now - 3600000 });
  await db.reminders.put({ id: 'dr1', title: '钓鱼', at: new Date(new Date().setHours(23, 30, 0, 0)).getTime(), kind: 'reminder', characterId: 'muse', createdAt: now });
  await db.reminders.put({ id: 'dr2', title: '吃药', at: new Date(new Date().setHours(22, 0, 0, 0)).getTime(), kind: 'reminder', createdAt: now });
  const lrc = `[00:00.00]Give you a little honey\n[00:20.00]Make you spend a little money\n[00:40.00]You don't need it anyway\n[00:50.00]mind games until you lose control\n[00:55.00]I'm in the dark and you're my light\n[01:00.00]Glowing in the night\n[01:05.00]Don't stop the motion\n[01:10.00]We're infinity\n[01:15.00]Deep like oceans\n[01:20.00]Cause we're fireflies`;
  await db.tracks.put({ id: 'demo-track', title: 'Mind Games', artist: 'Sickick', source: 'url', url: 'about:blank', lrc, addedAt: 3.5, liked: true, cover: demoCover(0) });
  const more: [string, string][] = [['You And Me', 'Jamvana, ZEKEN'], ['Love Me', 'JMSN'], ['Lay Down', 'Caravan Palace'], ['Alive', '凌晨四点半']];
  await db.tracks.bulkPut(more.map(([title, artist], i) => ({ id: 'demo-t' + i, title, artist, source: 'url' as const, url: 'about:blank', addedAt: 2 + i, liked: i % 2 === 0, cover: demoCover(i + 1) })));
  await usePlayer.getState().load();
  usePlayer.setState({ currentId: 'demo-track', lyrics: parseLrc(lrc), position: 52, duration: 258, playing: false });
}

/** 演示用封面：纯代码生成的 SVG（夜空 / 海 / 教堂拱窗 / 雪山 / 花），无版权素材 */
function demoCover(i: number): string {
  const pal = [
    ['#2b2540', '#8f86b8', '#e9e4ff'],
    ['#1d2733', '#5c7a94', '#dfe9f2'],
    ['#3a3030', '#a88f86', '#f6e9e1'],
    ['#17222b', '#3f6f7d', '#cfe7e6'],
    ['#2a1f2b', '#b07a93', '#ffe1ec'],
  ][i % 5];
  const [a, b, c] = pal;
  const motif = [
    `<circle cx="140" cy="70" r="26" fill="${c}" opacity=".85"/><g fill="${c}">${Array.from({ length: 24 }, (_, k) => `<circle cx="${(k * 53) % 200}" cy="${(k * 37) % 120}" r="${k % 3 ? 0.8 : 1.4}" opacity=".7"/>`).join('')}</g><path d="M0 170 Q60 130 110 160 T200 150 V200 H0Z" fill="${a}" opacity=".9"/>`,
    `<path d="M0 120 Q50 105 100 120 T200 118 V200 H0Z" fill="${c}" opacity=".25"/><path d="M0 140 Q50 128 100 142 T200 138 V200 H0Z" fill="${c}" opacity=".35"/><circle cx="60" cy="60" r="18" fill="${c}" opacity=".9"/>`,
    `<g fill="none" stroke="${c}" stroke-width="2" opacity=".75"><path d="M40 200 V90 Q40 40 100 30 Q160 40 160 90 V200"/><path d="M70 200 V100 Q70 64 100 58 Q130 64 130 100 V200"/><path d="M100 58 V200"/></g><circle cx="100" cy="86" r="10" fill="${c}" opacity=".6"/>`,
    `<path d="M0 150 L50 80 L80 120 L120 50 L200 150 V200 H0Z" fill="${c}" opacity=".55"/><path d="M110 64 L120 50 L132 66 Z" fill="#fff" opacity=".9"/>`,
    `<g transform="translate(100 100)" fill="${c}" opacity=".85">${[0, 72, 144, 216, 288].map((r) => `<ellipse cy="-26" rx="16" ry="26" transform="rotate(${r})"/>`).join('')}<circle r="10" fill="${a}"/></g>`,
  ][i % 5];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="200" height="200" fill="url(#g)"/>${motif}</svg>`;
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}
