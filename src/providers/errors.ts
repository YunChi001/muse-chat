/** 把各家 API 的错误统一翻译成中文提示 */
export class ProviderError extends Error {
  status?: number;
  code: string;
  constructor(code: string, message: string, status?: number) {
    super(message);
    this.code = code;
    this.status = status;
    this.name = 'ProviderError';
  }
}

export function httpErrorToChinese(status: number, body: string): ProviderError {
  let detail = '';
  try {
    const j = JSON.parse(body);
    detail = j?.error?.message || j?.message || j?.error?.msg || j?.msg || (typeof j?.error === 'string' ? j.error : '') || '';
  } catch {
    detail = body.slice(0, 160);
  }
  const tail = detail ? `（${String(detail).slice(0, 140)}）` : '';
  switch (true) {
    case status === 400:
      return new ProviderError('bad_request', `请求参数有误，可能是模型名不对${tail}`, status);
    case status === 401:
      return new ProviderError('auth', `API Key 无效或已过期，请到设置里检查${tail}`, status);
    case status === 402:
      return new ProviderError('balance', `账户余额不足，请先充值${tail}`, status);
    case status === 403:
      return new ProviderError('forbidden', `没有权限访问该模型或地区受限${tail}`, status);
    case status === 404:
      return new ProviderError('not_found', `接口地址或模型不存在，请检查 Base URL 和模型名${tail}`, status);
    case status === 413:
      return new ProviderError('too_large', `上下文太长了，试试减少上下文条数${tail}`, status);
    case status === 429:
      return new ProviderError('rate_limit', `请求太频繁或额度已用完，稍后再试${tail}`, status);
    case status >= 500:
      return new ProviderError('server', `模型服务暂时不可用（${status}），稍后再试${tail}`, status);
    default:
      return new ProviderError('http', `请求失败（${status}）${tail}`, status);
  }
}

export function toChineseError(e: unknown): ProviderError {
  if (e instanceof ProviderError) return e;
  const err = e as { name?: string; message?: string };
  if (err?.name === 'AbortError') return new ProviderError('aborted', '已取消');
  const msg = err?.message || String(e);
  if (/Failed to fetch|NetworkError|Load failed|network|ERR_|ECONN|timeout/i.test(msg))
    return new ProviderError('network', '网络连接失败，请检查网络或 Base URL（是否需要代理？）');
  return new ProviderError('unknown', `出错了：${msg}`);
}
