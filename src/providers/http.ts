import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { httpErrorToChinese, ProviderError, toChineseError } from './errors';

export interface PostOptions {
  url: string;
  headers: Record<string, string>;
  body: unknown;
  signal?: AbortSignal;
}

/**
 * 发起流式 POST，逐块产出文本。
 * 1. 优先用 WebView fetch + ReadableStream，真正的逐 token 流式（首字最快）。
 * 2. 若 fetch 因 CORS / 网络层失败且运行在 Android 原生壳内，自动回退到 CapacitorHttp（原生请求，无 CORS 限制），
 *    一次性拿到完整 SSE 文本再交给解析器——牺牲流式但保证可用（如智谱 GLM 未开放 CORS）。
 */
export async function* postStream(opts: PostOptions): AsyncGenerator<string> {
  let res: Response;
  try {
    res = await fetch(opts.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...opts.headers },
      body: JSON.stringify(opts.body),
      signal: opts.signal,
    });
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    if (Capacitor.isNativePlatform()) {
      yield* nativeFallback(opts);
      return;
    }
    throw toChineseError(e);
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw httpErrorToChinese(res.status, text);
  }
  if (!res.body) {
    yield await res.text();
    return;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  const onAbort = () => reader.cancel().catch(() => {});
  opts.signal?.addEventListener('abort', onAbort);
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) yield decoder.decode(value, { stream: true });
    }
    const tail = decoder.decode();
    if (tail) yield tail;
  } finally {
    opts.signal?.removeEventListener('abort', onAbort);
  }
}

async function* nativeFallback(opts: PostOptions): AsyncGenerator<string> {
  try {
    const r = await CapacitorHttp.request({
      url: opts.url,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...opts.headers },
      data: opts.body,
      responseType: 'text',
      connectTimeout: 20000,
      readTimeout: 120000,
    });
    if (opts.signal?.aborted) throw new DOMException('aborted', 'AbortError');
    const text = typeof r.data === 'string' ? r.data : JSON.stringify(r.data);
    if (r.status >= 400) throw httpErrorToChinese(r.status, text);
    yield text;
  } catch (e) {
    if ((e as Error)?.name === 'AbortError' || e instanceof ProviderError) throw e;
    throw toChineseError(e);
  }
}

/** 普通 GET JSON（用于获取模型列表），同样带原生回退 */
export async function getJson(url: string, headers: Record<string, string>, signal?: AbortSignal): Promise<any> {
  try {
    const res = await fetch(url, { headers, signal });
    const text = await res.text();
    if (!res.ok) throw httpErrorToChinese(res.status, text);
    return JSON.parse(text);
  } catch (e) {
    if (e instanceof ProviderError || (e as Error)?.name === 'AbortError') throw e;
    if (Capacitor.isNativePlatform()) {
      const r = await CapacitorHttp.request({ url, method: 'GET', headers });
      if (r.status >= 400) throw httpErrorToChinese(r.status, typeof r.data === 'string' ? r.data : JSON.stringify(r.data));
      return typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
    }
    throw toChineseError(e);
  }
}
