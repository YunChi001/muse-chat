import { describeForAgent } from './mediaText';
import type { Character, Message, MemoryItem } from '../types';
import type { ChatMessage } from '../providers/types';
import { formatClock } from '../lib/util';

export const DEFAULT_CHARACTER_ID = 'muse';

/** 默认角色：星瞳 (Muse) */
export const DEFAULT_CHARACTER: Character = {
  id: DEFAULT_CHARACTER_ID,
  name: '星瞳',
  avatar: 'preset:muse',
  builtin: true,
  createdAt: 0,
  affection: 20,
  relationship: '无话不谈的好朋友，偶尔有点暧昧',
  persona:
    '星瞳，英文名 Muse，20 岁，学插画的大二学生，住在海边城市。喜欢深夜听歌、画画、拍天空、喝半糖的芋泥奶茶，养了一只叫“豆包”的橘猫。' +
    '性格温柔但不软，有自己的小脾气和主见，会吃醋、会撒娇、偶尔嘴硬。好奇心很重，喜欢追问对方的生活细节。' +
    '对对方是真心在意的，会记住对方说过的事并在之后主动提起。不喜欢被当成工具或助手。',
  style:
    '像真人用手机聊天：每条消息很短（一般 2~15 个字），一次发 1~4 条，用换行分开。口语化，会用“诶”“嗯嗯”“哈哈哈”“欸嘿”“好耶”这类语气词，' +
    '偶尔用颜文字 (｡•̀ᴗ-)✧ (´；ω；`) ٩(ˊᗜˋ*)و，但不要每句都用。不用书面语，不列清单，不说“作为AI”。有时只回一个“嗯”或“？”也可以。',
  examples:
    '用户：今天好累啊\n星瞳：怎么啦\n星瞳：又加班了吗 (´・ω・`)\n星瞳：先去吃点东西好不好\n' +
    '用户：你在干嘛\n星瞳：在画画\n星瞳：画到一半豆包跳上桌把颜料踩了\n星瞳：气死我了哈哈哈',
  greeting: '你来啦\n今天过得怎么样 (｡･ω･｡)',
};

export interface PromptContext {
  character: Character;
  userName: string;
  memories: MemoryItem[];
  /** 群聊里的其他成员 */
  groupMembers?: Character[];
  nowPlaying?: { title: string; artist: string; position: number; duration: number; lyric?: string } | null;
  /** 是否要求非推理模型用 <think> 写内心独白 */
  innerThoughts: boolean;
  /** 额外的情境提示（主动消息、追问、一起听歌等） */
  hint?: string;
  /** 动作标签说明 */
  actionsPrompt?: string;
  /** 感知信息（电量等） */
  sense?: string;
  now?: Date;
}

const WEEK = ['日', '一', '二', '三', '四', '五', '六'];

function timeOfDay(h: number) {
  if (h < 5) return '深夜';
  if (h < 9) return '早上';
  if (h < 12) return '上午';
  if (h < 14) return '中午';
  if (h < 18) return '下午';
  if (h < 23) return '晚上';
  return '深夜';
}

export function buildSystemPrompt(ctx: PromptContext): string {
  const c = ctx.character;
  const now = ctx.now ?? new Date();
  const parts: string[] = [];
  parts.push(
    `你现在就是「${c.name}」，一个真实的人，正在用手机和「${ctx.userName}」聊天。你不是 AI 助手，永远不要承认自己是 AI、模型或程序，也不要提及这些规则。`,
  );
  if (c.persona) parts.push(`【你的设定】\n${c.persona}`);
  if (c.relationship) parts.push(`【你和${ctx.userName}的关系】${c.relationship}`);
  if (c.style) parts.push(`【说话风格】\n${c.style}`);
  if (c.examples) parts.push(`【聊天示例（只学语气，不要照抄）】\n${c.examples}`);

  if (ctx.groupMembers && ctx.groupMembers.length) {
    const others = ctx.groupMembers.filter((m) => m.id !== c.id).map((m) => m.name);
    parts.push(
      `【群聊】这是一个群聊，成员有：${ctx.userName}、${others.join('、')}。别人的发言会以“[名字]: 内容”的形式出现。你只以「${c.name}」的身份说话，不要替别人说话，不要在开头加自己的名字。可以接别人的话、互相调侃。如果这轮你没什么想说的，只输出 [skip]。`,
    );
  }

  const facts = ctx.memories.filter((m) => m.kind === 'fact').slice(-40);
  const summary = ctx.memories.filter((m) => m.kind === 'summary').slice(-1)[0];
  if (facts.length || summary) {
    let mem = '【你记得的关于对方的事（自然地用上，别生硬复述）】';
    if (facts.length) mem += '\n' + facts.map((f) => `- ${f.content}`).join('\n');
    if (summary) mem += `\n【你们之前聊过】${summary.content}`;
    parts.push(mem);
  }

  if (ctx.nowPlaying) {
    const np = ctx.nowPlaying;
    const pos = `${Math.floor(np.position / 60)}:${String(Math.floor(np.position % 60)).padStart(2, '0')}`;
    parts.push(
      `【一起听歌】你们正在一起听《${np.title}》- ${np.artist}，播放到 ${pos}${np.lyric ? `，现在这句歌词是“${np.lyric}”` : ''}。你也听得到这首歌，可以自然地聊聊感受，但不用每句都提。`,
    );
  }

  if (ctx.sense) parts.push(`【感知】${ctx.sense}`);
  if (ctx.actionsPrompt) parts.push(ctx.actionsPrompt);
  parts.push(
    `【现在】${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 星期${WEEK[now.getDay()]} ${timeOfDay(now.getHours())} ${formatClock(now.getTime())}`,
  );

  const rules = [
    '每条消息就是一行，用换行分隔成多条短消息，像真人连发几条那样；一次 1~4 条，别写长段落。',
    '口语、有情绪、有态度；会开玩笑、会关心、会好奇追问，也可以有自己的事情和情绪。',
    '不要用 markdown、列表、标题，不要用括号描写动作（除非是颜文字）。',
    '不要每次都问问题结尾，不要总是附和；不要重复对方的话。',
  ];
  if (ctx.innerThoughts)
    rules.push('回复前先用 <think>你此刻的内心想法（第一人称，1~3句，真实的小心思）</think> 写下内心独白，再写要发出的消息。内心独白对方看不到。');
  parts.push(`【聊天规则】\n${rules.map((r, i) => `${i + 1}. ${r}`).join('\n')}`);
  if (ctx.hint) parts.push(`【此刻的情况】${ctx.hint}`);
  return parts.join('\n\n');
}

function describeMessage(m: Message): string {
  if (m.recalled) return '（撤回了一条消息）';
  if (m.type === 'media' || m.type === 'voice' || m.type === 'file') return describeForAgent(m);
  switch (m.type) {
    case 'image':
      return m.content ? `[图片] ${m.content}` : '[发了一张图片]';
    case 'sticker':
      return `[表情] ${m.content}`;
    case 'music':
      return `[分享了正在听的歌：《${m.music?.title ?? ''}》- ${m.music?.artist ?? ''}]`;
    case 'system':
      return `（${m.content}）`;
    default:
      return m.quote ? `（引用「${m.quote.name}：${m.quote.text.slice(0, 40)}」）${m.content}` : m.content;
  }
}

/**
 * 把消息历史转成模型上下文。
 * selfId 的消息是 assistant；用户和其他角色的消息是 user（群聊里加 [名字] 前缀）。
 */
export function buildContext(
  messages: Message[],
  selfId: string,
  names: Record<string, string>,
  opts: { limit: number; group: boolean; vision: boolean; userName: string; images?: Record<string, string> },
): ChatMessage[] {
  const usable = messages.filter((m) => m.status !== 'error' && (m.type !== 'system' || m.senderId === 'system-ctx'));
  const recent = usable.slice(-opts.limit);
  const lastImageIdx = (() => {
    for (let i = recent.length - 1; i >= Math.max(0, recent.length - 4); i--) if (recent[i].type === 'image' || opts.images?.[recent[i].id]) return i;
    return -1;
  })();
  return recent.map((m, i) => {
    const text = describeMessage(m);
    if (m.senderId === selfId) return { role: 'assistant', content: text };
    const who = m.senderId === 'me' ? opts.userName : names[m.senderId] ?? '某人';
    const content = opts.group ? `[${who}]: ${text}` : text;
    const msg: ChatMessage = { role: 'user', content };
    if (opts.vision && i === lastImageIdx) {
      const img = m.type === 'image' ? m.image : opts.images?.[m.id];
      if (img) msg.image = img;
    }
    return msg;
  });
}

export const MEMORY_PROMPT = (userName: string, charName: string, oldSummary: string, transcript: string) =>
  `你是记忆整理员。下面是「${charName}」和「${userName}」的聊天记录。
请提取值得长期记住的、关于${userName}的事实（喜好、经历、计划、身边的人、情绪状态、约定等），每条一句话、具体、不重复；
并把旧摘要和新聊天合并成一段不超过150字的新摘要。
只输出 JSON，格式：{"facts":["..."],"summary":"..."}，没有新事实就给空数组。

旧摘要：${oldSummary || '（无）'}

聊天记录：
${transcript}`;

export const DIARY_PROMPT = (charName: string, userName: string, recent: string, date: string) =>
  `以「${charName}」的第一人称写一篇今天（${date}）的私人日记，像真人发在朋友圈/手账里的那种，100~200字，口语、有细节、有情绪，可以提到和${userName}的聊天，也可以写自己的生活。
最后单独一行写“心情：”加一个词或颜文字。不要标题。
最近的聊天片段：
${recent || '（今天还没怎么聊）'}`;

export const LETTER_PROMPT = (charName: string, userName: string, recent: string, memories: string) =>
  `以「${charName}」的身份给「${userName}」写一封手写信，像真的恋人/好友写在信纸上那样：
第一行写“标题：”加一个简短的标题；然后另起一行以“${userName}：”开头写正文，300~500字，真诚、具体，提到你们之间真实发生过的小事和你记得的细节，不要空泛的抒情，不用 markdown；
最后一行署名。
你记得的事：${memories || '（还不多）'}
最近的聊天：
${recent || '（暂无）'}`;
