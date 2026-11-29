import { db } from '../db';
import { useChat } from '../store/chat';
import { useSettings } from '../store/settings';
import type { MemoryItem } from '../types';
import { uid } from '../lib/util';
import { complete, extractJson } from './llm';
import { DIARY_PROMPT, LETTER_PROMPT, MEMORY_PROMPT } from './prompt';

const inflight = new Set<string>();
export const MEMORY_EVERY = 16;

function norm(s: string) {
  return s.replace(/[\s，。,.！!？?、]/g, '').toLowerCase();
}

/** 新事实与已有事实是否重复（包含关系即视为重复） */
export function isDuplicateFact(fact: string, existing: string[]): boolean {
  const n = norm(fact);
  if (n.length < 2) return true;
  return existing.some((e) => {
    const m = norm(e);
    return m === n || (m.length > 6 && n.includes(m)) || (n.length > 6 && m.includes(n));
  });
}

export async function listMemories(characterId: string): Promise<MemoryItem[]> {
  const list = await db.memories.where('characterId').equals(characterId).toArray();
  return list.sort((a, b) => a.updatedAt - b.updatedAt);
}

export async function saveMemory(item: MemoryItem) {
  await db.memories.put({ ...item, updatedAt: Date.now() });
}

export async function deleteMemory(id: string) {
  await db.memories.delete(id);
}

export function maybeExtractMemory(convId: string) {
  if (!useSettings.getState().autoMemory) return;
  const conv = useChat.getState().conversations.find((c) => c.id === convId);
  const msgs = useChat.getState().messages[convId] ?? [];
  const cursor = conv?.memoryCursor ?? 0;
  const fresh = msgs.filter((m) => m.createdAt > cursor && m.type !== 'system');
  if (fresh.length >= MEMORY_EVERY) void extractMemory(convId).catch(() => {});
}

/** 整理记忆：提取事实 + 滚动摘要。返回新增事实条数 */
export async function extractMemory(convId: string, force = false): Promise<number> {
  if (inflight.has(convId)) return 0;
  inflight.add(convId);
  try {
    const chat = useChat.getState();
    const conv = chat.conversations.find((c) => c.id === convId);
    if (!conv) return 0;
    const msgs = await chat.loadMessages(convId);
    const cursor = force ? 0 : conv.memoryCursor ?? 0;
    const fresh = msgs.filter((m) => m.createdAt > cursor && m.type !== 'system').slice(-80);
    if (!fresh.length) return 0;
    const s = useSettings.getState();
    const names: Record<string, string> = { me: s.userName };
    for (const id of conv.memberIds) names[id] = chat.characters[id]?.name ?? '角色';
    const transcript = fresh
      .map((m) => `${names[m.senderId] ?? '某人'}: ${m.type === 'music' ? `[分享歌曲 ${m.music?.title}]` : m.type === 'image' ? '[图片]' : m.content}`)
      .join('\n');
    let added = 0;
    for (const charId of conv.memberIds) {
      const ch = chat.characters[charId];
      if (!ch) continue;
      const existing = await listMemories(charId);
      const oldSummary = existing.find((m) => m.kind === 'summary');
      const text = await complete(s.providerConfig(ch.model), '你是一个严谨的信息整理助手，只输出 JSON。', MEMORY_PROMPT(s.userName, ch.name, oldSummary?.content ?? '', transcript));
      const j = extractJson<{ facts?: string[]; summary?: string }>(text);
      if (!j) continue;
      const known = existing.filter((m) => m.kind === 'fact').map((m) => m.content);
      const now = Date.now();
      for (const f of (j.facts ?? []).map((x) => String(x).trim()).filter(Boolean).slice(0, 12)) {
        if (isDuplicateFact(f, known)) continue;
        known.push(f);
        await db.memories.put({ id: uid('mem_'), characterId: charId, kind: 'fact', content: f, createdAt: now, updatedAt: now });
        added++;
      }
      if (j.summary && String(j.summary).trim()) {
        await db.memories.put({
          id: oldSummary?.id ?? uid('mem_'),
          characterId: charId,
          kind: 'summary',
          content: String(j.summary).trim(),
          createdAt: oldSummary?.createdAt ?? now,
          updatedAt: now,
        });
      }
    }
    const last = fresh[fresh.length - 1];
    await chat.updateConversation(convId, { memoryCursor: last.createdAt });
    return added;
  } finally {
    inflight.delete(convId);
  }
}

/** 让角色写一篇日记 */
export async function writeDiary(characterId: string): Promise<void> {
  const chat = useChat.getState();
  const s = useSettings.getState();
  const ch = chat.characters[characterId];
  if (!ch) throw new Error('角色不存在');
  const conv = chat.conversations.find((c) => c.kind === 'single' && c.memberIds[0] === characterId);
  let recent = '';
  if (conv) {
    const msgs = await chat.loadMessages(conv.id);
    recent = msgs
      .filter((m) => m.type !== 'system')
      .slice(-30)
      .map((m) => `${m.senderId === 'me' ? s.userName : ch.name}: ${m.type === 'text' ? m.content : '[' + m.type + ']'}`)
      .join('\n');
  }
  const d = new Date();
  const date = `${d.getMonth() + 1}月${d.getDate()}日`;
  const text = await complete(s.providerConfig(ch.model), `你是${ch.name}。${ch.persona}`, DIARY_PROMPT(ch.name, s.userName, recent, date));
  const m = /(?:^|\n)\s*心情[:：]\s*(.+)\s*$/.exec(text);
  const mood = m ? m[1].trim() : '';
  const content = m ? text.slice(0, m.index).trim() : text.trim();
  if (!content) throw new Error('模型没有写出日记内容');
  await db.diaries.put({ id: uid('d_'), characterId, kind: 'diary', content, mood, createdAt: Date.now() });
  s.set({ lastDiaryAt: Date.now() });
}

/** 让角色给用户写一封信（参考 93194） */
export async function writeLetter(characterId: string): Promise<void> {
  const chat = useChat.getState();
  const s = useSettings.getState();
  const ch = chat.characters[characterId];
  if (!ch) throw new Error('角色不存在');
  const conv = chat.conversations.find((c) => c.kind === 'single' && c.memberIds[0] === characterId);
  let recent = '';
  if (conv) {
    const msgs = await chat.loadMessages(conv.id);
    recent = msgs.filter((m) => m.type === 'text').slice(-40).map((m) => `${m.senderId === 'me' ? s.userName : ch.name}: ${m.content}`).join('\n');
  }
  const mems = (await listMemories(characterId)).map((m) => m.content).slice(-20).join('；');
  const text = await complete(s.providerConfig(ch.model), `你是${ch.name}。${ch.persona}`, LETTER_PROMPT(ch.name, s.userName, recent, mems));
  const lines = text.trim().split('\n');
  const title = lines[0].replace(/^标题[:：]\s*/, '').trim().slice(0, 30);
  const content = lines.slice(1).join('\n').trim() || text.trim();
  await db.diaries.put({ id: uid('d_'), characterId, kind: 'letter', title, content, mood: '', createdAt: Date.now() });
}
