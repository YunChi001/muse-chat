/**
 * 气泡切分器：把一段 AI 回复拆成多条“像真人一样”的短消息。
 * 分隔规则（人设提示中要求模型遵守）：
 *   - 换行（单个或多个）
 *   - 显式分隔符 ||| 、[split]、<br>、<split>
 * 代码块 ``` ``` 内的换行不拆。
 * 过长的单行会在中文句末标点处再切一刀（可配置）。
 */

export const SKIP_TOKEN = '[skip]';

const DELIM_RE = /\|\|\||\[split\]|<split\s*\/?>|<br\s*\/?>/gi;

export interface SplitOptions {
  /** 单条气泡最大长度；超过则尝试在句末标点处切分。0 表示不切。 */
  maxLen?: number;
  /** 需要去掉的说话人前缀（如 “星瞳：”） */
  names?: string[];
}

export function cleanBubble(s: string, names: string[] = []): string {
  let t = s.replace(/\u200b/g, '').trim();
  for (const n of names) {
    if (!n) continue;
    const re = new RegExp(`^(?:\\[?${escapeRe(n)}\\]?)\\s*[:：]\\s*`);
    t = t.replace(re, '');
  }
  // 去掉模型偶尔加的项目符号/引号包裹
  t = t.replace(/^[-*•]\s+/, '');
  if (/^「[^「」]*」$/.test(t) || /^"[^"]*"$/.test(t) || /^“[^“”]*”$/.test(t)) t = t.slice(1, -1).trim();
  return t;
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 句末切分点（不在括号内，避免拆坏颜文字） */
function sentenceCuts(text: string): number[] {
  const cuts: number[] = [];
  let depth = 0;
  const chars = [...text];
  let pos = 0;
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    pos += c.length;
    if ('(（[【「'.includes(c)) depth++;
    else if (')）]】」'.includes(c)) depth = Math.max(0, depth - 1);
    else if (depth === 0 && '。！？!?…~～'.includes(c)) {
      const next = chars[i + 1];
      if (next && '。！？!?…~～'.includes(next)) continue; // 连续标点作为一个整体
      cuts.push(pos);
    }
  }
  return cuts.filter((c) => c < text.length);
}

/** 把过长的一句按中文/英文句末标点切开 */
export function splitLong(text: string, maxLen: number): string[] {
  if (!maxLen || text.length <= maxLen) return [text];
  const out: string[] = [];
  let rest = text;
  while (rest.length > maxLen) {
    const cuts = sentenceCuts(rest).filter((c) => c >= 4);
    if (!cuts.length) break;
    const within = cuts.filter((c) => c <= maxLen);
    const cut = within.length ? within[within.length - 1] : cuts[0];
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out.filter(Boolean);
}

function isSkip(s: string) {
  return s.trim().toLowerCase() === SKIP_TOKEN;
}

/** 一次性切分完整文本 */
export function splitBubbles(text: string, opts: SplitOptions = {}): string[] {
  const s = new StreamingSplitter(opts);
  return [...s.push(text), ...s.end()];
}

/**
 * 流式切分：边收 token 边吐出已完整的气泡，让第一条消息尽早出现。
 */
export class StreamingSplitter {
  private buf = '';
  private inFence = false;
  private opts: Required<SplitOptions>;

  constructor(opts: SplitOptions = {}) {
    this.opts = { maxLen: opts.maxLen ?? 0, names: opts.names ?? [] };
  }

  /** 当前未完成气泡的文本（用于流式展示） */
  get partial(): string {
    return cleanBubble(this.buf.replace(DELIM_RE, ''), this.opts.names);
  }

  push(text: string): string[] {
    this.buf += text;
    const out: string[] = [];
    // eslint-disable-next-line no-constant-condition
    while (true) {
      const cut = this.findCut();
      if (!cut) break;
      const piece = this.buf.slice(0, cut.index);
      this.buf = this.buf.slice(cut.index + cut.len);
      this.emit(piece, out);
    }
    return out;
  }

  end(): string[] {
    const out: string[] = [];
    const rest = this.buf;
    this.buf = '';
    this.inFence = false;
    this.emit(rest, out);
    return out;
  }

  private emit(piece: string, out: string[]) {
    const c = cleanBubble(piece, this.opts.names);
    if (!c || isSkip(c)) return;
    if (c.startsWith('```')) {
      out.push(c);
      return;
    }
    out.push(...splitLong(c, this.opts.maxLen));
  }

  /** 寻找下一个切分点；代码块内只在闭合 ``` 后的换行处切 */
  private findCut(): { index: number; len: number } | null {
    const b = this.buf;
    if (this.inFence || b.trimStart().startsWith('```')) {
      const start = b.indexOf('```');
      const close = b.indexOf('```', start + 3);
      if (close === -1) {
        this.inFence = true;
        return null;
      }
      const nl = b.indexOf('\n', close + 3);
      if (nl === -1) return null;
      this.inFence = false;
      return { index: nl, len: 1 };
    }
    let best: { index: number; len: number } | null = null;
    const nl = /\r?\n+/.exec(b);
    if (nl) best = { index: nl.index, len: nl[0].length };
    DELIM_RE.lastIndex = 0;
    const dm = DELIM_RE.exec(b);
    if (dm && (!best || dm.index < best.index)) best = { index: dm.index, len: dm[0].length };
    // 若下一段以 ``` 开头，则在其之前切
    const fence = b.indexOf('```');
    if (fence > 0 && (!best || fence < best.index)) best = { index: fence, len: 0 };
    return best;
  }
}
