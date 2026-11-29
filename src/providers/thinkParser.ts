/**
 * 流式 <think>...</think> 标签分离器。
 * 一些模型（DeepSeek-R1 蒸馏版、Qwen QwQ、本地 Ollama 等）把推理写在正文的 <think> 标签里；
 * 我们的人设提示也可以让普通模型用 <think> 写“内心独白”。
 * 处理标签被拆在多个 chunk 中的情况。
 */
export interface ThinkChunk {
  reasoning: string;
  content: string;
}

const OPEN = ['<think>', '<thinking>'];
const CLOSE = ['</think>', '</thinking>'];

export class ThinkTagParser {
  private inThink = false;
  private pending = '';
  /** 是否已经输出过正文（正文开始后出现的 <think> 也照样识别） */
  private seenAny = false;

  feed(text: string): ThinkChunk {
    let s = this.pending + text;
    this.pending = '';
    let reasoning = '';
    let content = '';
    while (s.length) {
      const tags = this.inThink ? CLOSE : OPEN;
      let hit = -1;
      let tagLen = 0;
      for (const t of tags) {
        const i = s.indexOf(t);
        if (i !== -1 && (hit === -1 || i < hit)) {
          hit = i;
          tagLen = t.length;
        }
      }
      if (hit !== -1) {
        const before = s.slice(0, hit);
        if (this.inThink) reasoning += before;
        else content += before;
        this.inThink = !this.inThink;
        s = s.slice(hit + tagLen);
        continue;
      }
      // 没有完整标签：检查末尾是否是某个标签的前缀
      const keep = partialTagSuffix(s, tags);
      const body = s.slice(0, s.length - keep);
      this.pending = s.slice(s.length - keep);
      if (this.inThink) reasoning += body;
      else content += body;
      s = '';
    }
    if (content) this.seenAny = true;
    return { reasoning, content };
  }

  flush(): ThinkChunk {
    const rest = this.pending;
    this.pending = '';
    return this.inThink ? { reasoning: rest, content: '' } : { reasoning: '', content: rest };
  }

  get thinking() {
    return this.inThink;
  }

  get hasContent() {
    return this.seenAny;
  }
}

function partialTagSuffix(s: string, tags: string[]): number {
  let best = 0;
  for (const t of tags) {
    for (let n = Math.min(t.length - 1, s.length); n > 0; n--) {
      if (s.endsWith(t.slice(0, n))) {
        best = Math.max(best, n);
        break;
      }
    }
  }
  return best;
}
