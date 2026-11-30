import { previewMedia } from '../engine/mediaText';
import { create } from 'zustand';
import { db } from '../db';
import type { Character, Conversation, Message } from '../types';
import { uid } from '../lib/util';
import { splitBubbles } from '../engine/bubbleSplitter';

/** 正在“输入中”的实时状态（不持久化） */
export interface LiveTyping {
  senderId: string;
  /** 思考中：开始时间与已累计的思考文本 */
  thinkingText: string;
  thinkStartedAt: number;
  thinkingDone: boolean;
  /** stream 模式下当前未完成气泡 */
  partial: string;
  /** 是否显示“正在输入…” */
  typing: boolean;
  /** 工具调用中：状态条 “● 调用工具中 · 听歌、看位置”（参考 93197） */
  tool?: { active: boolean; labels: string[] } | null;
}

interface ChatStore {
  ready: boolean;
  characters: Record<string, Character>;
  conversations: Conversation[];
  messages: Record<string, Message[]>;
  live: Record<string, LiveTyping | null>;
  activeConvId: string | null;
  queueState: Record<string, string>;
  /** 中继连接状态变化时 +1（触发 UI 刷新） */
  agentTick?: number;

  loadAll: () => Promise<void>;
  loadMessages: (convId: string) => Promise<Message[]>;
  setActive: (convId: string | null) => void;
  addMessage: (m: Message) => Promise<void>;
  updateMessage: (id: string, convId: string, patch: Partial<Message>) => Promise<void>;
  deleteMessage: (id: string, convId: string) => Promise<void>;
  deleteTurn: (turnId: string, convId: string) => Promise<void>;
  setLive: (convId: string, live: LiveTyping | null) => void;
  patchLive: (convId: string, patch: Partial<LiveTyping>) => void;
  setQueueState: (convId: string, s: string) => void;

  upsertCharacter: (c: Character) => Promise<void>;
  deleteCharacter: (id: string) => Promise<void>;
  openSingleChat: (characterId: string) => Promise<string>;
  createGroup: (title: string, memberIds: string[]) => Promise<string>;
  updateConversation: (id: string, patch: Partial<Conversation>) => Promise<void>;
  deleteConversation: (id: string) => Promise<void>;
  clearConversation: (id: string) => Promise<void>;
  markUserRead: (convId: string) => Promise<void>;
}

export function previewOf(m: Message): string {
  if (m.recalled) return m.senderId === 'me' ? '你撤回了一条消息' : '对方撤回了一条消息';
  if (m.type === 'media' || m.type === 'voice' || m.type === 'file') return previewMedia(m);
  switch (m.type) {
    case 'image':
      return '[图片]';
    case 'sticker':
      return `[表情] ${m.content}`;
    case 'music':
      return `[一起听] ${m.music?.title ?? ''}`;
    case 'system':
      return m.content;
    default:
      return m.content;
  }
}

export const useChat = create<ChatStore>((set, get) => ({
  ready: false,
  characters: {},
  conversations: [],
  messages: {},
  live: {},
  activeConvId: null,
  queueState: {},

  loadAll: async () => {
    const [chars, convs] = await Promise.all([db.characters.toArray(), db.conversations.toArray()]);
    const characters: Record<string, Character> = {};
    for (const c of chars) characters[c.id] = c;
    set({ characters, conversations: sortConvs(convs), ready: true, messages: {} });
  },

  loadMessages: async (convId) => {
    const cached = get().messages[convId];
    if (cached) return cached;
    const list = await db.messages.where('[convId+createdAt]').between([convId, 0], [convId, Infinity]).toArray();
    set((s) => ({ messages: { ...s.messages, [convId]: list } }));
    return list;
  },

  setActive: (convId) => {
    set({ activeConvId: convId });
    if (convId) {
      const conv = get().conversations.find((c) => c.id === convId);
      if (conv && conv.unread) void get().updateConversation(convId, { unread: 0 });
    }
  },

  addMessage: async (m) => {
    await db.messages.put(m);
    set((s) => {
      const list = s.messages[m.convId] ? [...s.messages[m.convId], m] : undefined;
      return list ? { messages: { ...s.messages, [m.convId]: list } } : {};
    });
    const conv = get().conversations.find((c) => c.id === m.convId);
    if (conv) {
      const isActive = get().activeConvId === m.convId && !document.hidden;
      const unread = m.senderId !== 'me' && !isActive && m.type !== 'system' ? conv.unread + 1 : isActive ? 0 : conv.unread;
      await get().updateConversation(m.convId, { lastPreview: previewOf(m), updatedAt: m.createdAt, unread });
    }
  },

  updateMessage: async (id, convId, patch) => {
    await db.messages.update(id, patch);
    set((s) => {
      const list = s.messages[convId];
      if (!list) return {};
      return { messages: { ...s.messages, [convId]: list.map((m) => (m.id === id ? { ...m, ...patch } : m)) } };
    });
  },

  deleteMessage: async (id, convId) => {
    await db.messages.delete(id);
    set((s) => {
      const list = s.messages[convId];
      if (!list) return {};
      return { messages: { ...s.messages, [convId]: list.filter((m) => m.id !== id) } };
    });
    await refreshPreview(convId);
  },

  deleteTurn: async (turnId, convId) => {
    const ids = (get().messages[convId] ?? []).filter((m) => m.turnId === turnId).map((m) => m.id);
    await db.messages.bulkDelete(ids);
    set((s) => ({ messages: { ...s.messages, [convId]: (s.messages[convId] ?? []).filter((m) => m.turnId !== turnId) } }));
    await refreshPreview(convId);
  },

  setLive: (convId, live) => set((s) => ({ live: { ...s.live, [convId]: live } })),
  patchLive: (convId, patch) =>
    set((s) => {
      const cur = s.live[convId];
      if (!cur) return {};
      return { live: { ...s.live, [convId]: { ...cur, ...patch } } };
    }),
  setQueueState: (convId, st) => set((s) => ({ queueState: { ...s.queueState, [convId]: st } })),

  upsertCharacter: async (c) => {
    await db.characters.put(c);
    set((s) => ({ characters: { ...s.characters, [c.id]: c } }));
    // 同步单聊标题
    const conv = get().conversations.find((x) => x.kind === 'single' && x.memberIds[0] === c.id);
    if (conv && conv.title !== c.name) await get().updateConversation(conv.id, { title: c.name });
  },

  deleteCharacter: async (id) => {
    await db.characters.delete(id);
    await db.memories.where('characterId').equals(id).delete();
    await db.diaries.where('characterId').equals(id).delete();
    const convs = get().conversations.filter((c) => c.kind === 'single' && c.memberIds[0] === id);
    for (const c of convs) await get().deleteConversation(c.id);
    // 从群聊移除
    for (const g of get().conversations.filter((c) => c.kind === 'group' && c.memberIds.includes(id)))
      await get().updateConversation(g.id, { memberIds: g.memberIds.filter((m) => m !== id) });
    set((s) => {
      const characters = { ...s.characters };
      delete characters[id];
      return { characters };
    });
  },

  openSingleChat: async (characterId) => {
    const existing = get().conversations.find((c) => c.kind === 'single' && c.memberIds[0] === characterId);
    if (existing) return existing.id;
    const ch = get().characters[characterId];
    const now = Date.now();
    const conv: Conversation = {
      id: `c_${characterId}_${now.toString(36)}`,
      title: ch?.name ?? '聊天',
      kind: 'single',
      memberIds: [characterId],
      updatedAt: now,
      lastPreview: '',
      unread: 0,
    };
    await db.conversations.put(conv);
    set((s) => ({ conversations: sortConvs([...s.conversations, conv]), messages: { ...s.messages, [conv.id]: [] } }));
    if (ch?.greeting) {
      const turnId = uid('t_');
      const lines = splitBubbles(ch.greeting);
      for (let i = 0; i < lines.length; i++)
        await get().addMessage({ id: uid('m_'), convId: conv.id, senderId: ch.id, type: 'text', content: lines[i], createdAt: now + i, status: 'sent', turnId });
    }
    return conv.id;
  },

  createGroup: async (title, memberIds) => {
    const now = Date.now();
    const conv: Conversation = { id: uid('g_'), title, kind: 'group', memberIds, updatedAt: now, lastPreview: '群聊已创建', unread: 0 };
    await db.conversations.put(conv);
    set((s) => ({ conversations: sortConvs([...s.conversations, conv]), messages: { ...s.messages, [conv.id]: [] } }));
    const names = memberIds.map((id) => get().characters[id]?.name).filter(Boolean).join('、');
    await get().addMessage({ id: uid('m_'), convId: conv.id, senderId: 'system', type: 'system', content: `你邀请了 ${names} 加入群聊`, createdAt: now, status: 'sent' });
    return conv.id;
  },

  updateConversation: async (id, patch) => {
    await db.conversations.update(id, patch);
    set((s) => ({ conversations: sortConvs(s.conversations.map((c) => (c.id === id ? { ...c, ...patch } : c))) }));
  },

  deleteConversation: async (id) => {
    await db.messages.where('convId').equals(id).delete();
    await db.conversations.delete(id);
    set((s) => {
      const messages = { ...s.messages };
      delete messages[id];
      return { conversations: s.conversations.filter((c) => c.id !== id), messages, activeConvId: s.activeConvId === id ? null : s.activeConvId };
    });
  },

  clearConversation: async (id) => {
    await db.messages.where('convId').equals(id).delete();
    set((s) => ({ messages: { ...s.messages, [id]: [] } }));
    await get().updateConversation(id, { lastPreview: '', unread: 0, memoryCursor: 0 });
  },

  markUserRead: async (convId) => {
    const list = get().messages[convId] ?? [];
    const toMark = list.filter((m) => m.senderId === 'me' && m.status === 'sent');
    if (!toMark.length) return;
    await db.messages.bulkPut(toMark.map((m) => ({ ...m, status: 'read' as const })));
    set((s) => ({
      messages: { ...s.messages, [convId]: (s.messages[convId] ?? []).map((m) => (m.senderId === 'me' && m.status === 'sent' ? { ...m, status: 'read' } : m)) },
    }));
  },
}));

function sortConvs(list: Conversation[]) {
  return [...list].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updatedAt - a.updatedAt);
}

async function refreshPreview(convId: string) {
  const list = useChat.getState().messages[convId] ?? [];
  const last = list[list.length - 1];
  await useChat.getState().updateConversation(convId, { lastPreview: last ? previewOf(last) : '' });
}
