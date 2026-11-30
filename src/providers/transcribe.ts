/** 语音转写（v1.3）：服务商支持时才转（OpenAI whisper-1 / 硅基流动 SenseVoice），否则只给模型“语音 + 时长” */
import type { ProviderConfig } from './types';
import { trimSlash } from './types';

const MODELS: Record<string, string> = { openai: 'whisper-1', siliconflow: 'FunAudioLLM/SenseVoiceSmall', custom: 'whisper-1' };

export function canTranscribe(cfg: ProviderConfig) {
  return cfg.kind === 'openai' && !!MODELS[cfg.presetId] && !!cfg.apiKey;
}

export async function transcribe(blob: Blob, cfg: ProviderConfig, signal?: AbortSignal): Promise<string | null> {
  if (!canTranscribe(cfg)) return null;
  const fd = new FormData();
  const ext = /ogg/.test(blob.type) ? 'ogg' : /mp4|m4a/.test(blob.type) ? 'm4a' : 'webm';
  fd.append('file', blob, `voice.${ext}`);
  fd.append('model', MODELS[cfg.presetId]);
  const r = await fetch(`${trimSlash(cfg.baseUrl)}/audio/transcriptions`, { method: 'POST', headers: { Authorization: `Bearer ${cfg.apiKey}` }, body: fd, signal });
  if (!r.ok) return null;
  const j = await r.json().catch(() => null);
  return typeof j?.text === 'string' ? j.text.trim() : null;
}
