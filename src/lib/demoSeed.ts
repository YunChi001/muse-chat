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
  const lrc = `[00:00.00]mind games until you lose control\n[00:05.00]I'm in the dark and you're my light\n[00:10.00]Glowing in the night`;
  await db.tracks.put({ id: 'demo-track', title: 'Mind Games', artist: 'Sickick', source: 'url', url: 'about:blank', lrc, addedAt: 1, liked: true });
  await usePlayer.getState().load();
  usePlayer.setState({ currentId: 'demo-track', lyrics: parseLrc(lrc), position: 52, duration: 258, playing: false });
}
