import { postStream, getJson } from './http';
import { SSEParser } from './sse';
import { ProviderError } from './errors';
import type { ChatRequest, Delta, ModelProvider, ProviderConfig } from './types';
import { normalizeTurns, trimSlash } from './types';

/** 解析 Gemini streamGenerateContent?alt=sse 的一条 data */
export function parseGeminiData(data: string): Delta | null {
  let j: any;
  try {
    j = JSON.parse(data);
  } catch {
    return null;
  }
  if (j.error) throw new ProviderError('stream', `模型返回错误：${j.error.message ?? data}`);
  const parts: any[] = j.candidates?.[0]?.content?.parts ?? [];
  const out: Delta = {};
  for (const p of parts) {
    if (typeof p.text !== 'string') continue;
    if (p.thought) out.reasoning = (out.reasoning ?? '') + p.text;
    else out.content = (out.content ?? '') + p.text;
  }
  const block = j.promptFeedback?.blockReason;
  if (block && !out.content) throw new ProviderError('blocked', `内容被安全策略拦截（${block}）`);
  return out.reasoning || out.content ? out : null;
}

export class GeminiProvider implements ModelProvider {
  readonly kind = 'gemini' as const;
  constructor(private cfg: ProviderConfig) {}

  async *stream(req: ChatRequest): AsyncGenerator<Delta> {
    const contents = normalizeTurns(req.messages).map((m) => {
      const parts: any[] = [];
      const im = m.image && /^data:([^;]+);base64,(.*)$/.exec(m.image);
      if (im) parts.push({ inline_data: { mime_type: im[1], data: im[2] } });
      parts.push({ text: m.content || '（图片）' });
      return { role: m.role === 'assistant' ? 'model' : 'user', parts };
    });
    const generationConfig: Record<string, unknown> = { temperature: req.temperature, maxOutputTokens: req.maxTokens || undefined };
    if (/2\.5|gemini-3|thinking/.test(req.model)) generationConfig.thinkingConfig = { includeThoughts: true };
    const body = { contents, systemInstruction: { parts: [{ text: req.system }] }, generationConfig };
    const model = req.model.replace(/^models\//, '');
    const url = `${trimSlash(this.cfg.baseUrl)}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
    const parser = new SSEParser();
    for await (const chunk of postStream({ url, headers: { 'x-goog-api-key': this.cfg.apiKey }, body, signal: req.signal })) {
      for (const ev of parser.feed(chunk)) {
        const d = parseGeminiData(ev.data);
        if (d) yield d;
      }
    }
    for (const ev of parser.flush()) {
      const d = parseGeminiData(ev.data);
      if (d) yield d;
    }
  }

  async listModels(signal?: AbortSignal) {
    const j = await getJson(`${trimSlash(this.cfg.baseUrl)}/models?pageSize=200`, { 'x-goog-api-key': this.cfg.apiKey }, signal);
    return (j?.models ?? [])
      .filter((m: any) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
      .map((m: any) => String(m.name).replace(/^models\//, ''));
  }
}
