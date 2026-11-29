import { AnthropicProvider } from './anthropic';
import { GeminiProvider } from './gemini';
import { OpenAIProvider } from './openai';
import { ProviderError, toChineseError } from './errors';
import type { ModelProvider, ProviderConfig } from './types';
import { getPreset } from './presets';

export * from './types';
export { PRESETS, getPreset } from './presets';
export { ProviderError, toChineseError } from './errors';

export function createProvider(cfg: ProviderConfig): ModelProvider {
  switch (cfg.kind) {
    case 'anthropic':
      return new AnthropicProvider(cfg);
    case 'gemini':
      return new GeminiProvider(cfg);
    default:
      return new OpenAIProvider(cfg);
  }
}

export function validateConfig(cfg: ProviderConfig): ProviderError | null {
  if (!cfg.baseUrl || !/^https?:\/\/.+/.test(cfg.baseUrl.trim())) return new ProviderError('config', 'Base URL 格式不正确，应以 http:// 或 https:// 开头');
  if (getPreset(cfg.presetId).needsKey && !cfg.apiKey.trim()) return new ProviderError('config', '还没有填写 API Key，请先到「设置 → 模型」里填写');
  if (!cfg.model.trim()) return new ProviderError('config', '请先选择或填写模型名');
  return null;
}

export interface TestResult {
  ok: boolean;
  message: string;
  firstTokenMs?: number;
  reply?: string;
}

/** 测试连接：发送一句极短请求，测量首字延迟 */
export async function testConnection(cfg: ProviderConfig): Promise<TestResult> {
  const bad = validateConfig(cfg);
  if (bad) return { ok: false, message: bad.message };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  const t0 = performance.now();
  let first: number | undefined;
  let reply = '';
  try {
    const p = createProvider(cfg);
    for await (const d of p.stream({
      system: '你是连接测试助手，只回复“连接成功”四个字。',
      messages: [{ role: 'user', content: '测试' }],
      model: cfg.model,
      maxTokens: cfg.model.includes('reasoner') ? 256 : 16,
      temperature: 0,
      signal: ctrl.signal,
    })) {
      if (first == null && (d.content || d.reasoning)) first = Math.round(performance.now() - t0);
      if (d.content) reply += d.content;
      if (reply.length > 40) break;
    }
    return { ok: true, message: `连接成功${first != null ? `，首字 ${first}ms` : ''}`, firstTokenMs: first, reply };
  } catch (e) {
    const err = (e as Error)?.name === 'AbortError' ? new ProviderError('timeout', '连接超时（30 秒无响应）') : toChineseError(e);
    return { ok: false, message: err.message };
  } finally {
    clearTimeout(timer);
  }
}
