/**
 * 外部 Agent（v1.3）：通过中继（邀请码）或手动桥接加入聊天，不需要 API Key。
 */
import { db } from '../db';
import { useChat } from '../store/chat';
import { useSettings } from '../store/settings';
import { ThinkTagParser } from '../providers/thinkParser';
import { splitBubbles } from './bubbleSplitter';
import { typingDelay } from './delays';
import { extractActions } from './actions';
import { DEFAULT_CHARACTER } from './prompt';
import { RelayClient, DEFAULT_RELAY, formatOutgoing, genRoomCode, type RelayMessage } from '../transport/relay';
import { sleep, uid } from '../lib/util';
import type { Character, Message } from '../types';
import { describeForAgent } from './mediaText';

/** Agent 回复 → 思考 + 多条气泡（纯函数，单测用） */
export function splitAgentReply(text: string, maxLen = 60): { thought: string; bubbles: string[] } {
  const p = new ThinkTagParser();
  const a = p.feed(text.replace(/\r\n/g, '\n'));
  const b = p.flush();
  const thought = (a.reasoning + b.reasoning).trim();
  const body = a.content + b.content;
  const bubbles = splitBubbles(body, { maxLen }).filter((x) => x.trim() && x.trim() !== '[skip]');
  return { thought, bubbles };
}

/** 手动桥接：把角色设定 + 最近对话打包成一段可以直接粘贴给 Agent 的提示词 */
export function buildBridgePrompt(o: { agentName: string; userName: string; persona?: string; history: { who: string; text: string }[]; group?: string[] }): string {
  const lines = o.history.slice(-30).map((h) => `${h.who}：${h.text}`);
  return `你在聊天 App「星瞳 Muse」里扮演「${o.agentName}」，正在和「${o.userName}」${o.group?.length ? `以及 ${o.group.join('、')} 在群里` : ''}聊天。
${o.persona ? `【人设】\n${o.persona}\n` : ''}【最近的聊天记录】
${lines.join('\n') || '（还没有消息，主动打个招呼吧）'}

【请直接写出你接下来要发的消息】
- 像真人发微信：口语、短句；一行就是一条气泡，一次 1~4 行。
- 可以先用 <think>内心想法</think> 写一两句内心独白（会显示成可折叠的思考块），对方看不到。
- 不要 markdown，不要写“${o.agentName}：”前缀。`;
}

const clients = new Map<string, RelayClient>();
const lastConv = new Map<string, string>();
const waiting = new Map<string, ReturnType<typeof setTimeout>>();

export function relayStatus(charId: string) {
  return clients.get(charId)?.status ?? 'offline';
}

function convsOf(charId: string) {
  return useChat.getState().conversations.filter((c) => c.memberIds.includes(charId));
}

/** 把 Agent 的一段回复按拟人节奏送达 */
export async function deliverAgentReply(convId: string, charId: string, text: string, extra?: { attachment?: RelayMessage['attachment'] }) {
  const chat = useChat.getState();
  const ch = chat.characters[charId];
  if (!ch) return;
  const s = useSettings.getState();
  const t = waiting.get(convId);
  if (t) clearTimeout(t);
  waiting.delete(convId);
  const { thought, bubbles } = splitAgentReply(text, s.maxBubbleLen);
  const turnId = uid('t_');
  chat.setLive(convId, { senderId: charId, thinkingText: '', thinkStartedAt: Date.now(), thinkingDone: true, partial: '', typing: true, tool: null });
  let first = true;
  try {
    for (const raw of bubbles) {
      const { text: b, actions } = extractActions(raw);
      for (const a of actions) if (a.type === 'status') await applyStatus(charId, a);
      if (!b) continue;
      if (!first && s.replyMode === 'human') await sleep(typingDelay(b, s.typingSpeed));
      await useChat.getState().addMessage({
        id: uid('m_'),
        convId,
        senderId: charId,
        type: 'text',
        content: b,
        thought: first && thought && s.showThoughts ? { text: thought, ms: 0, source: 'tag' } : undefined,
        createdAt: Date.now(),
        status: 'sent',
        turnId,
      });
      first = false;
    }
    if (extra?.attachment) {
      const a = extra.attachment;
      const isImg = /^image\//.test(a.type ?? '') || /\.(png|jpe?g|gif|webp)$/i.test(a.name);
      await useChat.getState().addMessage({
        id: uid('m_'),
        convId,
        senderId: charId,
        type: isImg ? 'media' : 'file',
        content: a.name,
        attachments: [{ id: uid('a_'), kind: isImg ? 'image' : 'file', name: a.name, mime: a.type ?? 'application/octet-stream', size: a.size ?? 0, url: a.url }],
        createdAt: Date.now(),
        status: 'sent',
        turnId,
      });
    }
  } finally {
    useChat.getState().setLive(convId, null);
  }
}

async function applyStatus(charId: string, a: { emoji?: string; text: string; minutes?: number }) {
  const ch = useChat.getState().characters[charId];
  if (!ch) return;
  await useChat.getState().upsertCharacter({ ...ch, status: { kind: 'custom', emoji: a.emoji, text: a.text, until: a.minutes ? Date.now() + a.minutes * 60000 : undefined } });
}

function onRelayMessage(charId: string, m: RelayMessage) {
  const chat = useChat.getState();
  const ch = chat.characters[charId];
  if (!ch?.agent) return;
  void chat.upsertCharacter({ ...ch, agent: { ...ch.agent, since: m.id, lastSeen: Date.now() } });
  const convId = lastConv.get(charId) ?? convsOf(charId).find((c) => c.kind === 'single')?.id ?? convsOf(charId)[0]?.id;
  if (!convId) return;
  void deliverAgentReply(convId, charId, m.text, { attachment: m.attachment });
}

export function connectAgent(ch: Character) {
  if (ch.agent?.kind !== 'relay' || !ch.agent.room) return;
  clients.get(ch.id)?.close();
  const c = new RelayClient(ch.agent.base ?? DEFAULT_RELAY, ch.agent.room, (m) => onRelayMessage(ch.id, m), ch.agent.since ?? '', () => {
    useChat.setState((st) => ({ agentTick: (st.agentTick ?? 0) + 1 }));
  });
  clients.set(ch.id, c);
  c.connect();
}

export function disconnectAgent(charId: string) {
  clients.get(charId)?.close();
  clients.delete(charId);
}

/** 启动：给所有中继 Agent 建立订阅（App 在前台时保持） */
export function startAgents() {
  if (new URLSearchParams(location.search).get('demo')) return; // 演示/测试模式不连公网中继
  for (const ch of Object.values(useChat.getState().characters)) if (ch.agent?.kind === 'relay') connectAgent(ch);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    for (const ch of Object.values(useChat.getState().characters)) if (ch.agent?.kind === 'relay' && relayStatus(ch.id) === 'offline') connectAgent(ch);
  });
}

/** 新建一个外部 Agent 角色 + 单聊 */
export async function createAgent(o: { name: string; avatar: string; kind: 'relay' | 'manual'; room?: string; base?: string; persona?: string; noConnect?: boolean }): Promise<{ char: Character; convId: string }> {
  const now = Date.now();
  const char: Character = {
    ...DEFAULT_CHARACTER,
    id: uid('agent_'),
    name: o.name.trim() || 'Muse',
    avatar: o.avatar,
    persona: o.persona ?? `${o.name} 是用户自己的个人 AI 助手，通过${o.kind === 'relay' ? '邀请码中继' : '手动桥接'}加入聊天。`,
    greeting: '',
    builtin: false,
    createdAt: now,
    signature: o.kind === 'relay' ? '通过邀请码加入 · 无需 API Key' : '手动桥接',
    agent: { kind: o.kind, room: o.room ?? (o.kind === 'relay' ? genRoomCode() : undefined), base: o.base ?? DEFAULT_RELAY, joinedAt: now, sentUpTo: now },
  };
  await useChat.getState().upsertCharacter(char);
  const convId = await useChat.getState().openSingleChat(char.id);
  if (char.agent?.kind === 'relay' && !o.noConnect) connectAgent(char);
  return { char, convId };
}

/**
 * 轮到 Agent 发言：中继 Agent → 把它还没看过的消息发过去，显示“等待回复”；
 * 手动桥接 → 什么都不做（用户用“复制提示词 / 粘贴回复”）。
 */
export async function agentTurn(convId: string, charId: string) {
  const chat = useChat.getState();
  const ch = chat.characters[charId];
  if (!ch?.agent || ch.agent.kind !== 'relay') return;
  const s = useSettings.getState();
  const conv = chat.conversations.find((c) => c.id === convId);
  const list = chat.messages[convId] ?? (await chat.loadMessages(convId));
  const since = ch.agent.sentUpTo ?? 0;
  const fresh = list.filter((m) => m.createdAt > since && m.senderId !== charId && m.type !== 'system' && !m.recalled);
  if (!fresh.length) return;
  lastConv.set(charId, convId);
  let client = clients.get(charId);
  if (!client) {
    connectAgent(ch);
    client = clients.get(charId);
  }
  if (!client) return;
  const names: Record<string, string> = { me: s.userName };
  for (const c of Object.values(chat.characters)) names[c.id] = c.name;
  const lines: string[] = [];
  for (const m of fresh) {
    const who = names[m.senderId] ?? '某人';
    for (const a of m.attachments ?? []) {
      if (!a.mediaId) continue;
      const row = await db.media.get(a.mediaId);
      if (row && row.size <= 15 * 1024 * 1024) {
        const url = await client.publishFile(row.blob, a.name, conv?.kind === 'group' ? `${who} 发来` : '').catch(() => null);
        if (url) continue;
      }
      lines.push(formatOutgoing(who, `[${a.kind === 'image' ? '图片' : a.kind === 'video' ? '视频' : a.kind === 'audio' ? '语音' : '文件'}：${a.name}（未能上传）]`));
    }
    const text = describeForAgent(m);
    if (text) lines.push(conv?.kind === 'group' || m.senderId !== 'me' ? formatOutgoing(who, text) : text);
  }
  if (lines.length) await client.publish(lines.join('\n'));
  await chat.upsertCharacter({ ...ch, agent: { ...ch.agent, sentUpTo: fresh[fresh.length - 1].createdAt } });
  // “正在输入”最多挂 90 秒
  chat.setLive(convId, { senderId: charId, thinkingText: '', thinkStartedAt: Date.now(), thinkingDone: true, partial: '', typing: true, tool: null });
  const t = waiting.get(convId);
  if (t) clearTimeout(t);
  waiting.set(
    convId,
    setTimeout(() => {
      waiting.delete(convId);
      const live = useChat.getState().live[convId];
      if (live?.senderId === charId) useChat.getState().setLive(convId, null);
    }, 90000),
  );
}

/** 手动桥接：生成提示词 */
export function bridgePromptFor(convId: string, charId: string): string {
  const chat = useChat.getState();
  const s = useSettings.getState();
  const ch = chat.characters[charId];
  const conv = chat.conversations.find((c) => c.id === convId);
  const list = (chat.messages[convId] ?? []).filter((m) => !m.recalled && (m.type !== 'system' || m.senderId === 'system-ctx'));
  const names: Record<string, string> = { me: s.userName };
  for (const c of Object.values(chat.characters)) names[c.id] = c.name;
  return buildBridgePrompt({
    agentName: ch?.name ?? 'Muse',
    userName: s.userName,
    persona: ch?.persona,
    history: list.map((m: Message) => ({ who: m.senderId === charId ? ch?.name ?? '我' : names[m.senderId] ?? '系统', text: describeForAgent(m) })),
    group: conv?.kind === 'group' ? conv.memberIds.filter((id) => id !== charId).map((id) => names[id]) : undefined,
  });
}
