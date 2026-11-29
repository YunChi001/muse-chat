/**
 * 增量 SSE (Server-Sent Events) 解析器。
 * 规范参考 WHATWG HTML §9.2；实现思路参考 eventsource-parser (MIT) 与 NextChat (MIT)，代码为本项目独立编写。
 * 支持：跨 chunk 的半行、CRLF/LF/CR、多行 data、注释行、event 字段。
 */
export interface SSEEvent {
  event?: string;
  data: string;
}

export class SSEParser {
  private buf = '';
  private data: string[] = [];
  private event: string | undefined;

  feed(chunk: string): SSEEvent[] {
    let text = this.buf + chunk;
    const out: SSEEvent[] = [];
    // 以 \r 结尾时可能是 \r\n 被拆开，先把这个 \r 留到下次
    let carry = '';
    if (text.endsWith('\r')) {
      carry = '\r';
      text = text.slice(0, -1);
    }
    // 按行切分，保留最后一个可能不完整的行
    const lines = text.split(/\r\n|\n|\r/);
    this.buf = (lines.pop() ?? '') + carry;
    for (const line of lines) this.processLine(line, out);
    return out;
  }

  /** 流结束时调用，冲刷残留事件 */
  flush(): SSEEvent[] {
    const out: SSEEvent[] = [];
    if (this.buf) {
      this.processLine(this.buf.replace(/\r$/, ''), out);
      this.buf = '';
    }
    this.dispatch(out);
    return out;
  }

  private processLine(line: string, out: SSEEvent[]) {
    if (line === '') {
      this.dispatch(out);
      return;
    }
    if (line.startsWith(':')) return; // 注释 / 心跳
    const idx = line.indexOf(':');
    const field = idx === -1 ? line : line.slice(0, idx);
    let value = idx === -1 ? '' : line.slice(idx + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'data') this.data.push(value);
    else if (field === 'event') this.event = value;
  }

  private dispatch(out: SSEEvent[]) {
    if (this.data.length === 0) {
      this.event = undefined;
      return;
    }
    out.push({ event: this.event, data: this.data.join('\n') });
    this.data = [];
    this.event = undefined;
  }
}

/** 一次性解析完整 SSE 文本（用于原生 HTTP 回退） */
export function parseSSEText(text: string): SSEEvent[] {
  const p = new SSEParser();
  return [...p.feed(text), ...p.flush()];
}
