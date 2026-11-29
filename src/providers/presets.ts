import type { ProviderKind } from './types';

export interface ProviderPreset {
  id: string;
  name: string;
  kind: ProviderKind;
  baseUrl: string;
  models: string[];
  keyUrl?: string;
  note?: string;
  needsKey: boolean;
}

/** 内置服务商预设。模型列表只是常用示例，可在设置里点击“获取模型列表”或手动输入。 */
export const PRESETS: ProviderPreset[] = [
  {
    id: 'deepseek', name: 'DeepSeek 深度求索', kind: 'openai', baseUrl: 'https://api.deepseek.com',
    models: ['deepseek-chat', 'deepseek-reasoner'], keyUrl: 'https://platform.deepseek.com/api_keys', needsKey: true,
    note: 'deepseek-reasoner 会返回思考过程（reasoning_content），在聊天中显示为可折叠的思考块。',
  },
  { id: 'openai', name: 'OpenAI', kind: 'openai', baseUrl: 'https://api.openai.com/v1', models: ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4o'], keyUrl: 'https://platform.openai.com/api-keys', needsKey: true },
  { id: 'anthropic', name: 'Anthropic Claude', kind: 'anthropic', baseUrl: 'https://api.anthropic.com/v1', models: ['claude-sonnet-4-5', 'claude-haiku-4-5', 'claude-opus-4-1'], keyUrl: 'https://console.anthropic.com/settings/keys', needsKey: true },
  { id: 'gemini', name: 'Google Gemini', kind: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', models: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'], keyUrl: 'https://aistudio.google.com/apikey', needsKey: true },
  { id: 'qwen', name: '通义千问 DashScope', kind: 'openai', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', models: ['qwen-plus', 'qwen-turbo', 'qwen-max'], keyUrl: 'https://bailian.console.aliyun.com/', needsKey: true },
  { id: 'kimi', name: 'Kimi 月之暗面', kind: 'openai', baseUrl: 'https://api.moonshot.cn/v1', models: ['kimi-k2-turbo-preview', 'moonshot-v1-8k', 'moonshot-v1-32k'], keyUrl: 'https://platform.moonshot.cn/console/api-keys', needsKey: true },
  { id: 'zhipu', name: '智谱 GLM', kind: 'openai', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', models: ['glm-4-flash', 'glm-4.5-air', 'glm-4-plus'], keyUrl: 'https://open.bigmodel.cn/usercenter/apikeys', needsKey: true, note: '智谱接口未开放跨域，App 内会自动改用原生请求（非逐字流式）。' },
  { id: 'siliconflow', name: '硅基流动 SiliconFlow', kind: 'openai', baseUrl: 'https://api.siliconflow.cn/v1', models: ['deepseek-ai/DeepSeek-V3', 'deepseek-ai/DeepSeek-R1', 'Qwen/Qwen2.5-7B-Instruct'], keyUrl: 'https://cloud.siliconflow.cn/account/ak', needsKey: true },
  { id: 'openrouter', name: 'OpenRouter', kind: 'openai', baseUrl: 'https://openrouter.ai/api/v1', models: ['deepseek/deepseek-chat', 'anthropic/claude-sonnet-4.5', 'google/gemini-2.5-flash'], keyUrl: 'https://openrouter.ai/keys', needsKey: true },
  { id: 'ollama', name: 'Ollama / 本地模型', kind: 'openai', baseUrl: 'http://192.168.1.100:11434/v1', models: ['qwen2.5:7b', 'llama3.1:8b', 'deepseek-r1:7b'], needsKey: false, note: '手机上请填电脑的局域网 IP，并以 OLLAMA_HOST=0.0.0.0 OLLAMA_ORIGINS=* 启动 Ollama。' },
  { id: 'custom', name: '自定义（OpenAI 兼容）', kind: 'openai', baseUrl: 'https://', models: [], needsKey: false, note: '任何兼容 OpenAI /chat/completions 的服务都可以。' },
];

export function getPreset(id: string): ProviderPreset {
  return PRESETS.find((p) => p.id === id) ?? PRESETS[PRESETS.length - 1];
}
