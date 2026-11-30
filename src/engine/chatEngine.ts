/**
 * ChatEngine —— 拟人消息引擎。
 * 负责：回复调度（ReplyQueue）、流式生成、思考块、气泡切分与拟人延迟、已读回执、
 * 群聊轮流发言、连发追问(double text)、主动消息、一起听歌、自动记忆。
 */
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { Capacitor } from '@capacitor/core';
import { db } from '../db';
import { useChat } from '../store/chat';
import { useSettings } from '../store/settings';
import { usePlayer } from '../music/player';
import { createProvider, validateConfig, toChineseError } from '../providers';
import { ThinkTagParser } from '../providers/thinkParser';
import type { Message, MsgType, MusicInfo } from '../types';
import { AsyncQueue, isAbort, sleep, uid } from '../lib/util';
import { ReplyQueue } from './queue';
import { StreamingSplitter } from './bubbleSplitter';
import { reactionDelay, typingDelay } from './delays';
import { buildContext, buildSystemPrompt } from './prompt';
import { isReasoningModel } from './llm';
import { maybeExtractMemory } from './memory';
import { ACTIONS_PROMPT, extractActions, stripPartialTags, actionArgs, TOOL_LABELS, TOOL_NAMES, type Action } from './actions';
import { getSense } from '../lib/sense';
import { scheduleReminder, notifyNow, useBanner } from '../lib/notify';
import type { Thought, ToolCall, Attachment } from '../types';
import { agentTurn } from './agents';
import { builtinStickers } from '../lib/stickerPacks';
import { resizeImage } from '../lib/util';
import { isVisionModel } from './llm';

const queues = new Map<string, ReplyQueue>();
const followTimers = new Map<string, ReturnType<typeof setTimeout>>();
let lastActivity = Date.now();
let proactiveStreak = 0;

export const FOLLOW_UP_HINT =
  '你刚发完消息，对方还没回。像真人一样，你可以忍不住再补一句、追问、或者分享个小事；如果觉得没必要就只输出 [skip]。只发 1~2 条。';
export const PROACTIVE_HINT = (mins: number) =>
  `对方已经大约 ${mins} 分钟没说话了。你主动找对方聊点什么：分享你正在做的事、问问对方在干嘛、或者接着之前的话题。像真人一样自然，1~3 条。`;

function getQueue(convId: string): ReplyQueue {
  let q = queues.get(convId);
  const s = useSettings.getState();
  if (!q) {
    q = new ReplyQueue({
      debounceMs: s.debounceMs,
      mode: s.interruptMode,
      run: (signal) => respond(convId, signal),
      onState: (st) => useChat.getState().setQueueState(convId, st),
      onError: (e) => void postError(convId, e),
    });
    queues.set(convId, q);
  } else {
    q.setOptions({ debounceMs: s.debounceMs, mode: s.interruptMode });
  }
  return q;
}

export function bumpActivity() {
  lastActivity = Date.now();
}

function cancelFollowUp(convId: string) {
  const t = followTimers.get(convId);
  if (t) clearTimeout(t);
  followTimers.delete(convId);
}

export interface OutgoingMessage {
  type: MsgType;
  content: string;
  image?: string;
  music?: MusicInfo;
  quote?: Message['quote'];
  attachments?: Attachment[];
  mentions?: string[];
}

/** 用户发消息：立刻上屏，不阻塞；回复由队列调度 */
export async function sendUserMessage(convId: string, out: OutgoingMessage, opts: { reply?: boolean } = {}) {
  cancelFollowUp(convId);
  bumpActivity();
  proactiveStreak = 0;
  const msg: Message = {
    id: uid('m_'),
    convId,
    senderId: 'me',
    type: out.type,
    content: out.content,
    image: out.image,
    music: out.music,
    quote: out.quote,
    attachments: out.attachments,
    mentions: out.mentions,
    createdAt: Date.now(),
    status: 'sent',
  };
  await useChat.getState().addMessage(msg);
  if (opts.reply !== false) getQueue(convId).userMessage();
}

export function notifyTyping(convId: string) {
  bumpActivity();
  cancelFollowUp(convId);
  queues.get(convId)?.userTyping();
}

/** 立即让 AI 回复（可带情境提示） */
export function requestReply(convId: string, hint?: string) {
  getQueue(convId).triggerNow((signal) => respond(convId, signal, hint));
}

export function stopReply(convId: string) {
  queues.get(convId)?.cancel();
  cancelFollowUp(convId);
}

export function disposeAll() {
  for (const q of queues.values()) q.dispose();
  queues.clear();
  for (const t of followTimers.values()) clearTimeout(t);
  followTimers.clear();
}

/** 重新生成最后一轮 AI 回复 */
export async function regenerateLast(convId: string) {
  const chat = useChat.getState();
  const list = await chat.loadMessages(convId);
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i];
    if (m.senderId === 'me') break;
    if (m.type === 'system' && m.status === 'error') {
      await chat.deleteMessage(m.id, convId);
      continue;
    }
    if (m.turnId) {
      await chat.deleteTurn(m.turnId, convId);
      break;
    }
  }
  requestReply(convId);
}

async function postError(convId: string, e: unknown) {
  if (isAbort(e)) return;
  const err = toChineseError(e);
  await useChat.getState().addMessage({
    id: uid('m_'),
    convId,
    senderId: 'system',
    type: 'system',
    content: err.message,
    createdAt: Date.now(),
    status: 'error',
    error: err.code,
  });
}

function pickResponders(memberIds: string[], lastText: string, max: number): string[] {
  const chars = useChat.getState().characters;
  const members = memberIds.filter((id) => chars[id]);
  if (members.length <= 1) return members;
  const mentioned = members.filter((id) => lastText.includes(chars[id].name));
  if (mentioned.length) return mentioned;
  const shuffled = [...members].sort(() => Math.random() - 0.5);
  const k = 1 + Math.floor(Math.random() * Math.max(1, Math.min(max, members.length)));
  return shuffled.slice(0, k);
}

/** 一次完整的“回复”：可能包含多个角色（群聊）各自的一轮 */
async function respond(convId: string, signal: AbortSignal, hint?: string) {
  const chat = useChat.getState();
  const conv = chat.conversations.find((c) => c.id === convId);
  if (!conv) return;
  const s = useSettings.getState();
  const msgs = await chat.loadMessages(convId);
  // 看到消息 → 已读 → 开始打字
  await sleep(reactionDelay(s.typingSpeed), signal);
  if (s.readReceipts) await chat.markUserRead(convId);
  const lastUser = [...msgs].reverse().find((m) => m.senderId === 'me');
  const responders = conv.kind === 'group' ? pickResponders(conv.memberIds, lastUser?.content ?? '', s.groupMaxResponders) : conv.memberIds.slice(0, 1);
  let total = 0;
  for (let i = 0; i < responders.length; i++) {
    if (signal.aborted) return;
    if (i > 0) await sleep(500 + Math.random() * 900, signal);
    if (chat.characters[responders[i]]?.agent) {
      await agentTurn(convId, responders[i]);
      continue;
    }
    total += await generateTurn(convId, responders[i], signal, { hint, allowSkip: conv.kind === 'group' || !!hint });
  }
  if (!signal.aborted && total > 0) {
    scheduleFollowUp(convId);
    maybeExtractMemory(convId);
  }
}

function scheduleFollowUp(convId: string) {
  const s = useSettings.getState();
  const conv = useChat.getState().conversations.find((c) => c.id === convId);
  if (!s.doubleText || !conv || conv.kind !== 'single') return;
  if (Math.random() > 0.3) return;
  cancelFollowUp(convId);
  const delay = 7000 + Math.random() * 12000;
  followTimers.set(
    convId,
    setTimeout(() => {
      followTimers.delete(convId);
      if (document.hidden) return;
      getQueue(convId).triggerNow((signal) => generateTurn(convId, conv.memberIds[0], signal, { hint: FOLLOW_UP_HINT, allowSkip: true }).then(() => {}));
    }, delay),
  );
}

async function haptic() {
  if (!useSettings.getState().haptics || !Capacitor.isNativePlatform()) return;
  try {
    await Haptics.impact({ style: ImpactStyle.Light });
  } catch {
    /* ignore */
  }
}

interface TurnOptions {
  hint?: string;
  allowSkip?: boolean;
}

/**
 * 单个角色的一轮发言。返回送达的气泡数。
 * 生成（生产者）与送达（消费者）并行：第一条气泡一完整就上屏，后续按打字时长依次出现。
 */
export async function generateTurn(convId: string, charId: string, signal: AbortSignal, opts: TurnOptions = {}): Promise<number> {
  // 外部 Agent 没有模型配置：交给中继 / 手动桥接
  if (useChat.getState().characters[charId]?.agent) {
    if (!opts.hint) await agentTurn(convId, charId);
    return 0;
  }
  try {
    return await generateTurnInner(convId, charId, signal, opts);
  } finally {
    // 准备阶段（读记忆/感知）出错时也要收起“正在输入”
    useChat.getState().setLive(convId, null);
  }
}

async function generateTurnInner(convId: string, charId: string, signal: AbortSignal, opts: TurnOptions = {}): Promise<number> {
  const chat = useChat.getState();
  const s = useSettings.getState();
  const ch = chat.characters[charId];
  const conv = chat.conversations.find((c) => c.id === convId);
  if (!ch || !conv) return 0;
  const cfg = s.providerConfig(ch.model);
  const bad = validateConfig(cfg);
  if (bad) throw bad;
  // 立刻进入“思考中”：准备上下文/感知期间也算思考时间
  const liveStart = Date.now();
  chat.setLive(convId, { senderId: charId, thinkingText: '', thinkStartedAt: liveStart, thinkingDone: false, partial: '', typing: true, tool: null });

  const memories = (await db.memories.where('characterId').equals(charId).toArray()).sort((a, b) => a.updatedAt - b.updatedAt);
  const player = usePlayer.getState();
  const track = player.current();
  const nowPlaying =
    s.listenTogether && track && player.playing
      ? { title: track.title, artist: track.artist, position: player.position, duration: player.duration, lyric: player.currentLyric() }
      : null;
  const reasoningModel = isReasoningModel(cfg.model);
  const group = conv.kind === 'group' ? conv.memberIds.map((id) => chat.characters[id]).filter(Boolean) : undefined;
  // 内置“团子”贴纸 + 用户导入 / 收藏的表情包，AI 用 <sticker>名字</sticker> 引用
  const stickers = [...(await db.stickers.toArray()), ...builtinStickers()];
  const sense = s.sense ? await getSense() : null;
  const system = buildSystemPrompt({
    character: ch,
    userName: s.userName,
    memories,
    groupMembers: group,
    nowPlaying,
    innerThoughts: s.innerThoughts && s.showThoughts && !reasoningModel,
    hint: opts.hint,
    actionsPrompt: ACTIONS_PROMPT(stickers.map((x) => x.name)),
    sense: sense?.text,
  });
  const steps: NonNullable<Thought['steps']> = [];
  const tools: ToolCall[] = [];
  let rounds = 1;
  const preLabels: string[] = [];
  if (nowPlaying) {
    steps.push({ icon: '♪', label: `听歌 · ${nowPlaying.title}` });
    tools.push({ name: 'now_playing', label: '听歌', args: '{}', result: `${nowPlaying.title} - ${nowPlaying.artist}${nowPlaying.lyric ? ` 「${nowPlaying.lyric}」` : ''}`, ok: true, at: Date.now() });
    preLabels.push('听歌');
  }
  if (sense) {
    tools.push({ name: 'device_sense', label: '看看你那边', args: '{}', result: sense.short || sense.text.slice(0, 60), ok: true, at: Date.now() });
    if (sense.notable) {
      steps.push({ icon: '☁', label: `感知 · ${sense.short}` });
      preLabels.push('看看你那边');
    }
  }
  if (preLabels.length) useChat.getState().patchLive(convId, { tool: { active: true, labels: preLabels } });
  let firstMsgId: string | null = null;
  const names: Record<string, string> = { me: s.userName, 'system-ctx': '系统' };
  for (const c of Object.values(chat.characters)) names[c.id] = c.name;
  const history = useChat.getState().messages[convId] ?? [];
  const vision = s.vision || isVisionModel(cfg.model);
  // 多模态：最近一条带图片附件的消息，读出原图压到 1024px 交给识图模型
  const images: Record<string, string> = {};
  if (vision) {
    for (let i = history.length - 1; i >= Math.max(0, history.length - 4); i--) {
      const img = history[i].attachments?.find((a) => a.kind === 'image');
      if (!img) continue;
      try {
        const row = img.mediaId ? await db.media.get(img.mediaId) : undefined;
        images[history[i].id] = row ? await resizeImage(row.blob, 1024, 0.82) : img.thumb ?? '';
      } catch {
        if (img.thumb) images[history[i].id] = img.thumb;
      }
      break;
    }
  }
  const context = buildContext(history, charId, names, { limit: s.contextSize, group: conv.kind === 'group', vision, userName: s.userName, images });

  const provider = createProvider(cfg);
  const splitter = new StreamingSplitter({ maxLen: s.maxBubbleLen, names: [ch.name] });
  const think = new ThinkTagParser();
  const turnId = uid('t_');
  const t0 = performance.now();
  let thinkText = '';
  let thinkSource: 'reasoning' | 'tag' = 'tag';
  let thinkEnd: number | null = null;
  let gotContent = false;
  const out = new AsyncQueue<string>();
  let delivered = 0;
  let streamDone = false;


  let lastThinkPatch = 0;
  const patchThinking = (force = false) => {
    const now = performance.now();
    if (!force && now - lastThinkPatch < 60) return; // 节流，保证 60fps
    lastThinkPatch = now;
    useChat.getState().patchLive(convId, { thinkingText: thinkText });
  };

  const runAction = async (a: Action) => {
    const rec: ToolCall = { name: TOOL_NAMES[a.type], label: TOOL_LABELS[a.type], args: actionArgs(a), result: 'True', ok: true, at: Date.now() };
    tools.push(rec);
    try {
      const r = await runActionInner(a);
      if (r) rec.result = r;
    } catch (e) {
      rec.ok = false;
      rec.result = `False（${(e as Error)?.message ?? e}）`;
    }
  };

  const runActionInner = async (a: Action): Promise<string | void> => {
    const chatNow = useChat.getState();
    if (a.type === 'remind') {
      const r = { id: uid('rem_'), title: a.title, at: a.at, kind: 'reminder' as const, characterId: charId, createdAt: Date.now() };
      const notifId = await scheduleReminder(r, ch.name);
      await db.reminders.put({ ...r, notifId });
      const d = new Date(a.at);
      steps.push({ icon: '⏰', label: `定提醒 · ${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} ${a.title}` });
      return notifId != null ? `True（通知 #${notifId}）` : 'True';
    } else if (a.type === 'remember') {
      await db.memories.put({ id: uid('mem_'), characterId: charId, kind: 'fact', content: a.content, createdAt: Date.now(), updatedAt: Date.now() });
      steps.push({ icon: '✎', label: `记住 · ${a.content}` });
    } else if (a.type === 'sticker') {
      const st = stickers.find((x) => x.name === a.name) ?? stickers.find((x) => x.name.includes(a.name) || a.name.includes(x.name));
      if (st) {
        await chatNow.addMessage({ id: uid('m_'), convId, senderId: charId, type: 'sticker', content: st.name, image: st.image, createdAt: Date.now(), status: 'sent', turnId });
        delivered++;
      } else return 'False（没有这个表情包）';
    } else if (a.type === 'status') {
      await chatNow.upsertCharacter({ ...ch, status: { kind: 'custom', emoji: a.emoji, text: a.text, until: a.minutes ? Date.now() + a.minutes * 60000 : undefined } });
      steps.push({ icon: a.emoji || '●', label: `状态 · ${a.text}` });
    } else if (a.type === 'nudge') {
      await chatNow.addMessage({ id: uid('m_'), convId, senderId: 'system-ctx', type: 'system', content: `${ch.name} 拍了拍 ${s.userName}`, createdAt: Date.now(), status: 'sent' });
      steps.push({ icon: '✋', label: '拍一拍' });
    }
  };

  const thoughtNow = (): Thought | undefined =>
    (thinkText.trim() || steps.length || tools.length) && s.showThoughts
      ? {
          text: thinkText.trim(),
          ms: Math.round((thinkEnd ?? performance.now()) - t0),
          source: thinkSource,
          steps: steps.length ? [...steps] : undefined,
          rounds,
          tools: tools.length ? tools.map((x) => ({ ...x })) : undefined,
        }
      : undefined;

  const deliver = (async () => {
    let lastCommit = performance.now();
    for await (const raw of out) {
      if (signal.aborted) return;
      const { text, actions } = extractActions(raw);
      if (delivered > 0 && s.replyMode === 'human' && text) {
        useChat.getState().patchLive(convId, { typing: true });
        const need = typingDelay(text, s.typingSpeed);
        const elapsed = performance.now() - lastCommit;
        if (need > elapsed) await sleep(need - elapsed, signal);
      }
      const toolsBefore = tools.length;
      if (actions.length) {
        rounds++;
        const labels = [...new Set(actions.map((a) => TOOL_LABELS[a.type]))];
        useChat.getState().patchLive(convId, { tool: { active: true, labels } });
        for (const a of actions) await runAction(a);
        useChat.getState().patchLive(convId, { tool: { active: false, labels } });
      }
      // 后续动作产生的步骤/工具日志补进第一条消息的思考块
      if (firstMsgId && tools.length > toolsBefore) await useChat.getState().updateMessage(firstMsgId, convId, { thought: thoughtNow() });
      if (text) {
        const isFirst = firstMsgId === null;
        const id = uid('m_');
        await useChat.getState().addMessage({
          id,
          convId,
          senderId: charId,
          type: isKaomojiOnly(text) ? 'sticker' : 'text',
          content: text,
          thought: isFirst ? thoughtNow() : undefined,
          createdAt: Date.now(),
          status: 'sent',
          turnId,
        });
        if (isFirst) firstMsgId = id;
        delivered++;
        lastCommit = performance.now();
        void haptic();
        void backgroundNotify(convId, ch.name, text);
      }
      useChat.getState().patchLive(convId, { partial: s.replyMode === 'stream' ? stripPartialTags(splitter.partial) : '', typing: s.replyMode === 'human' ? out.size > 0 || !streamDone : true });
    }
  })();

  try {
    for await (const d of provider.stream({ system, messages: context, model: cfg.model, temperature: cfg.temperature, maxTokens: cfg.maxTokens, signal })) {
      if (signal.aborted) break;
      if (d.reasoning) {
        thinkSource = 'reasoning';
        thinkText += d.reasoning;
        patchThinking();
      }
      if (d.content) {
        const r = think.feed(d.content);
        if (r.reasoning) {
          thinkText += r.reasoning;
          patchThinking();
        }
        if (r.content) {
          if (!gotContent && r.content.trim()) {
            gotContent = true;
            thinkEnd = performance.now();
            patchThinking(true);
            useChat.getState().patchLive(convId, { thinkingDone: true, ...(preLabels.length ? { tool: { active: false, labels: preLabels } } : {}) });
          }
          for (const b of splitter.push(r.content)) out.push(b);
          if (s.replyMode === 'stream') useChat.getState().patchLive(convId, { partial: stripPartialTags(splitter.partial) });
        }
      }
    }
    const fr = think.flush();
    if (fr.reasoning) thinkText += fr.reasoning;
    if (fr.content) for (const b of splitter.push(fr.content)) out.push(b);
    for (const b of splitter.end()) out.push(b);
    streamDone = true;
    out.close();
    await deliver;
    if (signal.aborted) throw new DOMException('aborted', 'AbortError');
    if (delivered === 0 && !opts.allowSkip) {
      throw new Error(thinkText ? '模型只输出了思考内容，没有正文（可尝试调大“最大输出长度”）' : '模型没有返回任何内容，请重试');
    }
    return delivered;
  } catch (e) {
    out.close();
    await deliver.catch(() => {});
    throw e;
  } finally {
    useChat.getState().setLive(convId, null);
  }
}

async function backgroundNotify(convId: string, name: string, text: string) {
  const s = useSettings.getState();
  const chat = useChat.getState();
  if (document.hidden) {
    if (s.notifyInBackground && !chat.conversations.find((c) => c.id === convId)?.muted) await notifyNow(name, text, { convId });
    return;
  }
  if (chat.conversations.find((c) => c.id === convId)?.muted) return;
  if (chat.activeConvId !== convId) {
    const conv = chat.conversations.find((c) => c.id === convId);
    const ch = conv ? chat.characters[conv.memberIds[0]] : undefined;
    useBanner.getState().show({ title: conv?.kind === 'group' ? `${conv.title} · ${name}` : name, body: text, avatar: ch?.avatar, convId });
  }
}

const KAOMOJI_RE = /^[\p{P}\p{S}\p{M}\s\u0300-\u036f\u3000-\u303f\uff00-\uffefωДд∀ᴗᗜ⁄艸灬○◕‿◡ε╯╰ノ゜ﾟ･ｪ⊙▽≧≦]+$/u;
function isKaomojiOnly(text: string) {
  return /^\S{1,14}$/.test(text) && text.length >= 3 && KAOMOJI_RE.test(text) && /[()（）]/.test(text);
}

/* ---------------- 主动消息 ---------------- */

let proactiveTimer: ReturnType<typeof setInterval> | null = null;

export function startProactiveLoop() {
  if (proactiveTimer) return;
  const onAct = () => bumpActivity();
  window.addEventListener('pointerdown', onAct, { passive: true });
  window.addEventListener('keydown', onAct);
  proactiveTimer = setInterval(() => {
    const s = useSettings.getState();
    if (!s.proactiveMinutes || document.hidden) return;
    const idle = Date.now() - lastActivity;
    if (idle < s.proactiveMinutes * 60000 || proactiveStreak >= 2) return;
    const chat = useChat.getState();
    const active = chat.conversations.find((c) => c.id === chat.activeConvId && c.kind === 'single');
    const target = active ?? chat.conversations.find((c) => c.kind === 'single');
    if (!target || (queues.get(target.id)?.state ?? 'idle') !== 'idle') return;
    proactiveStreak++;
    lastActivity = Date.now();
    getQueue(target.id).triggerNow((signal) =>
      generateTurn(target.id, target.memberIds[0], signal, { hint: PROACTIVE_HINT(Math.round(idle / 60000)), allowSkip: true }).then(() => {}),
    );
  }, 20000);
}

/* ---------------- 一起听歌 ---------------- */

let lastSeq = 0;
export function startListenTogetherWatcher() {
  return usePlayer.subscribe((st) => {
    if (st.changeSeq === lastSeq || !st.playing) return;
    lastSeq = st.changeSeq;
    const s = useSettings.getState();
    if (!s.listenTogether) return;
    const chat = useChat.getState();
    const convId = chat.activeConvId ?? chat.conversations.find((c) => c.kind === 'single')?.id;
    const t = st.tracks.find((x) => x.id === st.currentId);
    if (!convId || !t) return;
    void shareNowPlaying(convId, true);
  });
}

/** 在聊天里发一张“正在听”的音乐卡片，并让 AI 回应 */
export async function shareNowPlaying(convId: string, reply = true) {
  const p = usePlayer.getState();
  const t = p.current();
  if (!t) return;
  await sendUserMessage(convId, { type: 'music', content: `${t.title} - ${t.artist}`, music: { trackId: t.id, title: t.title, artist: t.artist, cover: t.cover } }, { reply: false });
  // 系统胶囊 “音乐已播放”（参考 93207）
  await useChat.getState().addMessage({ id: uid('m_'), convId, senderId: 'system-ctx', type: 'system', content: '音乐已播放', createdAt: Date.now(), status: 'sent' });
  if (reply) {
    setTimeout(
      () => requestReply(convId, `对方刚刚开始放《${t.title}》- ${t.artist}，邀请你一起听。说说你对这首歌的第一反应（知道这首就聊聊，不熟就好奇地问或者描述听感），1~3 条。`),
      1200,
    );
  }
}

/** 拍一拍：插入系统提示并让角色回应 */
export async function nudge(convId: string, charId: string) {
  const s = useSettings.getState();
  const ch = useChat.getState().characters[charId];
  if (!ch) return;
  bumpActivity();
  const text = `你${s.nudgeText || '拍了拍'} ${ch.name}`;
  await useChat.getState().addMessage({ id: uid('m_'), convId, senderId: 'system-ctx', type: 'system', content: text, createdAt: Date.now(), status: 'sent' });
  requestReply(convId, `对方刚刚在聊天里“${s.nudgeText || '拍了拍'}”你（拍一拍）。像真人一样回应一下，可以害羞、吐槽或者回拍，1~2 条。`);
}
