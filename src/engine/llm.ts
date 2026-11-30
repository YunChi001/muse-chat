import { createProvider, validateConfig, type ProviderConfig } from '../providers';
import { ThinkTagParser } from '../providers/thinkParser';

/** 非流式用途（记忆整理、日记）：累积完整正文，忽略思考内容 */
export async function complete(cfg: ProviderConfig, system: string, user: string, signal?: AbortSignal): Promise<string> {
  const bad = validateConfig(cfg);
  if (bad) throw bad;
  const p = createProvider(cfg);
  const think = new ThinkTagParser();
  let out = '';
  for await (const d of p.stream({ system, messages: [{ role: 'user', content: user }], model: cfg.model, temperature: 0.7, maxTokens: Math.max(cfg.maxTokens, 1200), signal })) {
    if (d.content) out += think.feed(d.content).content;
  }
  out += think.flush().content;
  return out.trim();
}

/** 是否为原生推理模型（会返回 reasoning_content，不需要再让它写 <think>） */
export function isReasoningModel(model: string): boolean {
  return /reasoner|(^|[-/])r1\b|qwq|thinking|(^|[-/])o[134]\b|(^|[-/])o[134]-/i.test(model);
}

/** 从模型输出里尽量抠出 JSON 对象 */
export function extractJson<T = any>(text: string): T | null {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const src = fenced ? fenced[1] : text;
  const a = src.indexOf('{');
  const b = src.lastIndexOf('}');
  if (a === -1 || b <= a) return null;
  try {
    return JSON.parse(src.slice(a, b + 1)) as T;
  } catch {
    try {
      // 容错：去掉尾逗号、中文引号
      return JSON.parse(src.slice(a, b + 1).replace(/,\s*([}\]])/g, '$1').replace(/[“”]/g, '"')) as T;
    } catch {
      return null;
    }
  }
}

/** 是否为识图（多模态）模型：GPT-4o/4.1、Claude、Gemini、Qwen-VL、GLM-4V、Kimi vision、Llava 等 */
export function isVisionModel(model: string): boolean {
  return /gpt-4o|gpt-4\.1|gpt-5|claude|gemini|[-_/.]vl\b|-vl-|qwen-vl|qwen2(\.5)?-vl|qvq|glm-4v|glm-4\.5v|vision|llava|pixtral|minicpm-v|internvl/i.test(model);
}
