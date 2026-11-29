export type ProviderKind = 'openai' | 'anthropic' | 'gemini';

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  /** 可选图片（dataURL），仅在开启识图时发送 */
  image?: string;
}

export interface ChatRequest {
  system: string;
  messages: ChatMessage[];
  model: string;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}

/** 流式增量：reasoning 为模型原生思考内容，content 为正文 */
export interface Delta {
  reasoning?: string;
  content?: string;
}

export interface ProviderConfig {
  presetId: string;
  kind: ProviderKind;
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  maxTokens: number;
}

export interface ModelProvider {
  readonly kind: ProviderKind;
  stream(req: ChatRequest): AsyncGenerator<Delta>;
  listModels(signal?: AbortSignal): Promise<string[]>;
}

/** 合并相邻同角色消息，并保证首条为 user（Claude / Gemini 要求严格交替） */
export function normalizeTurns(messages: ChatMessage[]): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (const m of messages) {
    if (!m.content.trim() && !m.image) continue;
    const last = out[out.length - 1];
    if (last && last.role === m.role && !m.image && !last.image) {
      last.content = `${last.content}\n${m.content}`;
    } else {
      out.push({ ...m });
    }
  }
  if (out.length && out[0].role !== 'user') out.unshift({ role: 'user', content: '（对话开始）' });
  if (!out.length) out.push({ role: 'user', content: '（对话开始）' });
  return out;
}

export function trimSlash(u: string) {
  return u.trim().replace(/\/+$/, '');
}
