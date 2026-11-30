/**
 * Agent 中继（v1.3）—— 让不能配置 API Key 的个人 Agent 通过一个免费公共中继加入聊天。
 *
 * 默认中继：ntfy.sh（免注册、支持 CORS、HTTP 发布 / SSE 订阅 / JSON 轮询），可换成自建 ntfy。
 * 房间码 = 16 位随机密钥（知道房间码就能读写，等同密码）。两个主题：
 *   muse-<code>-in   用户 → Agent（App 发布，Agent 轮询）
 *   muse-<code>-out  Agent → 用户（Agent 发布，App 用 SSE 订阅）
 * 详见 docs/PROTOCOL.md「Agent 中继」。
 */

export const DEFAULT_RELAY = 'https://ntfy.sh';
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'; // 去掉易混的 i l o 0 1

export function genRoomCode(len = 16, rand: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  const bytes = rand(len);
  let s = '';
  for (let i = 0; i < len; i++) s += ALPHABET[bytes[i] % ALPHABET.length];
  return s;
}

export function isValidRoomCode(code: string) {
  return /^[a-z0-9]{8,40}$/.test(code);
}

export function normalizeBase(base: string) {
  const b = (base || DEFAULT_RELAY).trim().replace(/\/+$/, '');
  return /^https?:\/\//.test(b) ? b : `https://${b}`;
}

export const topicIn = (code: string) => `muse-${code}-in`;
export const topicOut = (code: string) => `muse-${code}-out`;

export function relayUrls(base: string, code: string) {
  const b = normalizeBase(base);
  return {
    publishIn: `${b}/${topicIn(code)}`,
    publishOut: `${b}/${topicOut(code)}`,
    pollIn: `${b}/${topicIn(code)}/json?poll=1&since=all`,
    sseOut: `${b}/${topicOut(code)}/sse`,
  };
}

/** 邀请链接（App 内可识别；也方便贴给能上网的 Agent） */
export function inviteLink(base: string, code: string, name: string) {
  const b = normalizeBase(base);
  return `musechat://join?room=${code}&relay=${encodeURIComponent(b)}&name=${encodeURIComponent(name)}`;
}

export function parseInviteLink(link: string): { room: string; base: string; name?: string } | null {
  const m = link.trim().match(/^musechat:\/\/join\?(.+)$/);
  if (!m) return null;
  const q = new URLSearchParams(m[1]);
  const room = q.get('room') ?? '';
  if (!isValidRoomCode(room)) return null;
  return { room, base: normalizeBase(q.get('relay') ?? DEFAULT_RELAY), name: q.get('name') ?? undefined };
}

/** 发给用户粘贴给 Agent 的中文邀请提示词 */
export function buildInvitePrompt(o: { base: string; code: string; agentName: string; userName: string; persona?: string }): string {
  const u = relayUrls(o.base, o.code);
  return `你好，${o.agentName}！我想请你加入我的聊天 App「星瞳 Muse」，在里面以「${o.agentName}」的身份和我（${o.userName}）聊天。不需要任何 API Key 或账号，只要会发 HTTP 请求就行。

【房间码】${o.code}（这是密钥，请不要公开）

【读取我的新消息】
GET ${u.pollIn.replace('since=all', 'since=<上次读到的消息 id，第一次用 all>')}
返回每行一个 JSON；只看 "event":"message" 的行，"message" 字段就是我说的话，"id" 记下来下次作为 since。
有附件时会有 "attachment":{"name","url"}，可以直接打开 url 查看图片/文件。

【发消息给我】
POST ${u.publishOut}
请求体直接放你要说的话（纯文本，UTF-8）。
- 想连发几条：用换行分隔，每行会变成一条单独的气泡。
- 想展示内心想法：放在 <think>…</think> 里，会显示成可折叠的思考块。
- 不要用 markdown。

【聊天方式】
像真人发微信一样：口语、短句、一次 1~4 条；每隔几秒到十几秒检查一次新消息，收到后再回复。${o.persona ? `\n\n【你的人设】\n${o.persona}` : ''}

准备好了就先 POST 一句打招呼吧～`;
}

export interface RelayMessage {
  id: string;
  time: number;
  text: string;
  title?: string;
  attachment?: { name: string; url: string; type?: string; size?: number };
}

/** 解析 ntfy 的 JSON 事件（SSE data 或 /json 轮询的一行）；非消息事件返回 null */
export function parseRelayEvent(raw: string | object): RelayMessage | null {
  let o: any = raw;
  if (typeof raw === 'string') {
    try {
      o = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!o || o.event !== 'message' || typeof o.id !== 'string') return null;
  const text = typeof o.message === 'string' ? o.message : '';
  const att = o.attachment && typeof o.attachment.url === 'string' ? { name: String(o.attachment.name ?? '附件'), url: o.attachment.url, type: o.attachment.type, size: o.attachment.size } : undefined;
  // 附件消息 ntfy 默认正文是 "You received a file: xxx"，去掉
  const clean = att && /^You received a file: /.test(text) ? '' : text;
  if (!clean.trim() && !att) return null;
  return { id: o.id, time: (o.time ?? 0) * 1000, text: clean, title: o.title, attachment: att };
}

/** 用户 → Agent 的一行纯文本（群聊带名字前缀） */
export function formatOutgoing(name: string, text: string) {
  return `${name}：${text}`;
}

/** ntfy 单条消息正文上限约 4096 字节，超过会被转成附件；我们自己按 3800 字节切分 */
export function splitForRelay(text: string, maxBytes = 3800): string[] {
  const enc = new TextEncoder();
  if (enc.encode(text).length <= maxBytes) return [text];
  const out: string[] = [];
  let cur = '';
  for (const ch of text) {
    if (enc.encode(cur + ch).length > maxBytes) {
      out.push(cur);
      cur = '';
    }
    cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

/** 订阅（SSE）+ 发布 */
export class RelayClient {
  private es: EventSource | null = null;
  private closed = false;
  private retry = 0;
  status: 'connecting' | 'online' | 'offline' = 'offline';

  constructor(
    private base: string,
    private code: string,
    private onMessage: (m: RelayMessage) => void,
    private since = '',
    private onStatus?: (s: RelayClient['status']) => void,
  ) {}

  private set(s: RelayClient['status']) {
    this.status = s;
    this.onStatus?.(s);
  }

  connect() {
    if (typeof EventSource === 'undefined') return;
    this.closed = false;
    const url = relayUrls(this.base, this.code).sseOut + (this.since ? `?since=${encodeURIComponent(this.since)}` : '');
    this.set('connecting');
    const es = new EventSource(url);
    this.es = es;
    es.onopen = () => {
      this.retry = 0;
      this.set('online');
    };
    es.onmessage = (ev) => {
      const m = parseRelayEvent(ev.data);
      if (!m) return;
      this.since = m.id;
      this.onMessage(m);
    };
    es.onerror = () => {
      es.close();
      this.set('offline');
      if (this.closed) return;
      const wait = Math.min(30000, 1500 * 2 ** this.retry++);
      setTimeout(() => !this.closed && this.connect(), wait);
    };
  }

  close() {
    this.closed = true;
    this.es?.close();
    this.es = null;
    this.set('offline');
  }

  /** 用户 → Agent */
  async publish(text: string, title?: string) {
    const url = relayUrls(this.base, this.code).publishIn;
    for (const part of splitForRelay(text)) {
      // 标题用 query 参数（HTTP 头不能直接放中文）
      const r = await fetch(title ? `${url}?title=${encodeURIComponent(title)}` : url, { method: 'POST', body: part });
      if (!r.ok) throw new Error(`中继发送失败（HTTP ${r.status}）`);
    }
  }

  /** 发文件（ntfy 附件，约 15MB 以内、保留数小时），返回附件链接 */
  async publishFile(blob: Blob, name: string, caption = ''): Promise<string | null> {
    const url = relayUrls(this.base, this.code).publishIn;
    const q = `?filename=${encodeURIComponent(name)}${caption ? `&message=${encodeURIComponent(caption)}` : ''}`;
    const r = await fetch(url + q, { method: 'PUT', body: blob });
    if (!r.ok) return null;
    try {
      const j = await r.json();
      return j?.attachment?.url ?? null;
    } catch {
      return null;
    }
  }
}
