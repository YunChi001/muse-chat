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
    mk('me', 'Mind Games - Sickick', { type: 'music', music: { trackId: 'demo-track', title: 'Mind Games', artist: 'Sickick', cover: demoCover(0) } }),
    mk('system-ctx', '音乐已播放', { type: 'system' }),
    mk('muse', '那我陪你听会儿歌', {
      thought: {
        text: '她累了。\n不追问了，放首歌陪她。',
        ms: 3800,
        source: 'reasoning',
        steps: [{ icon: '♪', label: '听歌 · Mind Games' }],
        rounds: 2,
        tools: [
          { name: 'now_playing', label: '听歌', args: '{}', result: 'Mind Games - Sickick 「mind games until you lose control」', ok: true, at: t + 4100 },
          { name: 'device_sense', label: '看看你那边', args: '{}', result: '电量 35%', ok: true, at: t + 4200 },
        ],
      },
      turnId: 't3',
    }),
    mk('muse', '(｡･ω･｡)', { type: 'sticker', turnId: 't3' }),
    mk('me', '明早七点叫我起床'),
    mk('muse', '好 七点我叫你', {
      thought: {
        text: '她明天要早起。\n先定好闹钟，再催她去睡。\n电量只剩 35% 了，顺便提醒充电。',
        ms: 2400,
        source: 'reasoning',
        steps: [{ icon: '⏰', label: '定提醒 · 07:00 起床' }, { icon: '☁', label: '感知 · 电量 35%' }],
        rounds: 3,
        tools: [
          { name: 'device_sense', label: '看看你那边', args: '{}', result: '电量 35%', ok: true, at: t + 12100 },
          { name: 'set_reminder', label: '定提醒', args: '{"at":"07:00","title":"起床"}', result: 'True（通知 #1024）', ok: true, at: t + 12300 },
        ],
      },
      turnId: 't4',
    }),
    mk('muse', '把手机插上电 35%了', { turnId: 't4' }),
    mk('muse', '现在去洗漱 一点躺下', { turnId: 't4' }),
  ];
  await db.messages.bulkPut(msgs);
  await useChat.getState().updateConversation(convId, { lastPreview: '现在去洗漱 一点躺下', updatedAt: t, unread: 0 });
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

/** v1.3 演示：媒体 / 语音 / 文件 / 贴纸 / 表情回应 / Agent（仅 ?demo=1&media=1，用于截图与冒烟测试） */
export async function seedMediaDemo() {
  const { ingestFile } = await import('./media');
  const { builtinStickers } = await import('./stickerPacks');
  const { createAgent } = await import('../engine/agents');
  const convId = 'c_muse';
  const chat = useChat.getState();
  let t = Date.now() - 600000;
  const add = (m: Partial<Message>) => chat.addMessage({ id: 'dm' + (t += 3000), convId, senderId: 'me', type: 'text', content: '', createdAt: t, status: 'read', ...m } as Message);
  const blobOf = async (u: string) => (await fetch(u)).blob();
  const imgs = [];
  for (const n of ['sea', 'sunset', 'aurora']) imgs.push(await ingestFile(new File([await blobOf(`bg/${n}.webp`)], `${n}.webp`, { type: 'image/webp' })));
  const file = await ingestFile(new File(['课程表 · 第 14 周'], '软件工程导论-期末复习.pdf', { type: 'application/pdf' }));
  await add({ type: 'file', content: file.name, attachments: [file] });
  await add({ type: 'sticker', content: '🥰' });
  await add({ type: 'media', attachments: imgs });
  await add({ senderId: 'muse', content: '哇 这几张好好看', reactions: { '❤️': ['me'] } });
  const praiseId = 'dm' + t;
  // 合成一段 3 秒的提示音当语音
  const sr = 8000, n = sr * 3, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.sin(i / 6) * 9000 * Math.abs(Math.sin(i / 2400)), true);
  const voice = await ingestFile(new Blob([buf], { type: 'audio/wav' }), '语音.wav', { kind: 'audio', duration: 3, waveform: Array.from({ length: 48 }, (_, i) => +(0.2 + 0.8 * Math.abs(Math.sin(i / 3.2))).toFixed(2)) });
  await add({ type: 'voice', attachments: [voice] });
  const st = builtinStickers()[4];
  await add({ senderId: 'muse', type: 'sticker', content: st.name, image: st.image });
  const muse = useChat.getState().characters['muse'];
  await add({ content: '对吧！明天去海边拍日落', quote: { id: praiseId, text: '哇 这几张好好看', name: muse?.name ?? '星瞳' } });
  await add({ senderId: 'muse', content: '@忆忆 晚上一起复习吗', mentions: [] });
  await useChat.getState().upsertCharacter({ ...useChat.getState().characters['muse'], signature: '今天也要好好吃饭', status: { kind: 'music', emoji: '🎧', text: '听歌中' } });
  await createAgent({ name: 'Muse', avatar: 'preset:muse', kind: 'relay', room: 'demo2x7k9qmb4tz', base: 'https://ntfy.sh', noConnect: true });
}
