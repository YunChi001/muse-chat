import { postStream, getJson } from './http';
import { SSEParser } from './sse';
import { ProviderError } from './errors';
import type { ChatRequest, Delta, ModelProvider, ProviderConfig } from './types';
import { normalizeTurns, trimSlash } from './types';

/** 解析 Anthropic Messages API 的 SSE 事件 */
export function parseAnthropicEvent(event: string | undefined, data: string): Delta | 'done' | null {
  let j: any;
  try {
    j = JSON.parse(data);
  } catch {
    return null;
  }
  const type = j.type ?? event;
  if (type === 'error') throw new ProviderError('stream', `模型返回错误：${j.error?.message ?? data}`);
  if (type === 'message_stop') return 'done';
  if (type === 'content_block_delta') {
    const d = j.delta ?? {};
    if (d.type === 'text_delta' && d.text) return { content: d.text };
    if (d.type === 'thinking_delta' && d.thinking) return { reasoning: d.thinking };
  }
  return null;
}

function dataUrlParts(u: string) {
  const m = /^data:([^;]+);base64,(.*)$/.exec(u);
  return m ? { media_type: m[1], data: m[2] } : null;
}

export class AnthropicProvider implements ModelProvider {
  readonly kind = 'anthropic' as const;
  constructor(private cfg: ProviderConfig) {}

  private headers() {
    return {
      'x-api-key': this.cfg.apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    };
  }

  async *stream(req: ChatRequest): AsyncGenerator<Delta> {
    const messages = normalizeTurns(req.messages).map((m) => {
      const img = m.image ? dataUrlParts(m.image) : null;
      return img
        ? { role: m.role, content: [{ type: 'image', source: { type: 'base64', ...img } }, { type: 'text', text: m.content || '（图片）' }] }
        : { role: m.role, content: m.content };
    });
    const body = {
      model: req.model,
      system: req.system,
      messages,
      max_tokens: req.maxTokens || 1024,
      temperature: req.temperature,
      stream: true,
    };
    const parser = new SSEParser();
    for await (const chunk of postStream({ url: `${trimSlash(this.cfg.baseUrl)}/messages`, headers: this.headers(), body, signal: req.signal })) {
      for (const ev of parser.feed(chunk)) {
        const d = parseAnthropicEvent(ev.event, ev.data);
        if (d === 'done') return;
        if (d) yield d;
      }
    }
    for (const ev of parser.flush()) {
      const d = parseAnthropicEvent(ev.event, ev.data);
      if (d && d !== 'done') yield d;
    }
  }

  async listModels(signal?: AbortSignal) {
    const j = await getJson(`${trimSlash(this.cfg.baseUrl)}/models`, this.headers(), signal);
    return (j?.data ?? []).map((m: any) => m.id).filter(Boolean);
  }
}
