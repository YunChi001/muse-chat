import { postStream, getJson } from './http';
import { SSEParser } from './sse';
import { ProviderError } from './errors';
import type { ChatRequest, Delta, ModelProvider, ProviderConfig } from './types';
import { normalizeTurns, trimSlash } from './types';

/**
 * 解析 OpenAI 兼容 chat.completions 流的一条 data。
 * 兼容：DeepSeek reasoning_content、OpenRouter reasoning、Qwen reasoning_content、错误对象。
 * 返回 'done' 表示 [DONE]。
 */
export function parseOpenAIData(data: string): Delta | 'done' | null {
  const d = data.trim();
  if (!d) return null;
  if (d === '[DONE]') return 'done';
  let j: any;
  try {
    j = JSON.parse(d);
  } catch {
    return null;
  }
  if (j.error) {
    const msg = typeof j.error === 'string' ? j.error : j.error.message || JSON.stringify(j.error);
    throw new ProviderError('stream', `模型返回错误：${msg}`);
  }
  const choice = j.choices?.[0];
  if (!choice) return null;
  const delta = choice.delta ?? choice.message ?? {};
  const out: Delta = {};
  const r = delta.reasoning_content ?? delta.reasoning ?? delta.thinking;
  if (typeof r === 'string' && r) out.reasoning = r;
  if (typeof delta.content === 'string' && delta.content) out.content = delta.content;
  // 非流式回退（个别网关忽略 stream=true）
  if (!out.content && typeof choice.text === 'string') out.content = choice.text;
  return out.reasoning || out.content ? out : null;
}

export class OpenAIProvider implements ModelProvider {
  readonly kind = 'openai' as const;
  constructor(private cfg: ProviderConfig) {}

  private headers(): Record<string, string> {
    const h: Record<string, string> = {};
    if (this.cfg.apiKey) h.Authorization = `Bearer ${this.cfg.apiKey}`;
    if (this.cfg.presetId === 'openrouter') {
      h['HTTP-Referer'] = 'https://github.com/YunChi001/muse-chat';
      h['X-Title'] = 'Muse Chat';
    }
    return h;
  }

  async *stream(req: ChatRequest): AsyncGenerator<Delta> {
    const msgs = normalizeTurns(req.messages).map((m) =>
      m.image
        ? { role: m.role, content: [{ type: 'text', text: m.content || '（图片）' }, { type: 'image_url', image_url: { url: m.image } }] }
        : { role: m.role, content: m.content },
    );
    const body: Record<string, unknown> = {
      model: req.model,
      stream: true,
      messages: [{ role: 'system', content: req.system }, ...msgs],
    };
    const isReasoner = /reasoner|r1|o1|o3|o4|thinking/i.test(req.model);
    if (req.temperature != null && !isReasoner) body.temperature = req.temperature;
    if (req.maxTokens) body.max_tokens = req.maxTokens;
    const parser = new SSEParser();
    // 个别网关会忽略 stream=true 直接返回完整 JSON：首块以 { 开头时切换为 JSON 模式
    let mode: 'unknown' | 'sse' | 'json' = 'unknown';
    let jsonBuf = '';
    for await (const chunk of postStream({ url: `${trimSlash(this.cfg.baseUrl)}/chat/completions`, headers: this.headers(), body, signal: req.signal })) {
      if (mode === 'unknown') {
        const t = chunk.trimStart();
        if (!t) continue;
        mode = t.startsWith('{') ? 'json' : 'sse';
      }
      if (mode === 'json') {
        jsonBuf += chunk;
        continue;
      }
      for (const ev of parser.feed(chunk)) {
        const d = parseOpenAIData(ev.data);
        if (d === 'done') return;
        if (d) yield d;
      }
    }
    if (mode === 'json') {
      const d = parseOpenAIData(jsonBuf);
      if (d && d !== 'done') yield d;
      return;
    }
    for (const ev of parser.flush()) {
      const d = parseOpenAIData(ev.data);
      if (d && d !== 'done') yield d;
    }
  }

  async listModels(signal?: AbortSignal): Promise<string[]> {
    const j = await getJson(`${trimSlash(this.cfg.baseUrl)}/models`, this.headers(), signal);
    const arr: any[] = j?.data ?? j?.models ?? [];
    return arr.map((m) => m.id ?? m.name).filter(Boolean).sort();
  }
}
