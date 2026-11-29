import { SSEParser, parseSSEText } from '../src/providers/sse';
import { ThinkTagParser } from '../src/providers/thinkParser';
import { parseOpenAIData } from '../src/providers/openai';
import { parseAnthropicEvent } from '../src/providers/anthropic';
import { parseGeminiData } from '../src/providers/gemini';
import { httpErrorToChinese, toChineseError } from '../src/providers/errors';
import { normalizeTurns } from '../src/providers/types';

describe('SSEParser', () => {
  it('parses events split across chunks', () => {
    const p = new SSEParser();
    expect(p.feed('data: {"a"')).toEqual([]);
    expect(p.feed(':1}\n')).toEqual([]);
    expect(p.feed('\ndata: second\n\n')).toEqual([{ event: undefined, data: '{"a":1}' }, { event: undefined, data: 'second' }]);
  });
  it('handles CRLF split between chunks and multi-line data', () => {
    const p = new SSEParser();
    const out = [...p.feed('event: x\r\ndata: a\r'), ...p.feed('\ndata: b\r\n\r\n')];
    expect(out).toEqual([{ event: 'x', data: 'a\nb' }]);
  });
  it('ignores comments and flushes trailing event', () => {
    expect(parseSSEText(': ping\n\ndata: [DONE]')).toEqual([{ event: undefined, data: '[DONE]' }]);
  });
});

describe('ThinkTagParser', () => {
  it('separates <think> content even when tags are split', () => {
    const t = new ThinkTagParser();
    const parts = ['<thi', 'nk>我在想', '…</th', 'ink>你好', '\n在吗'];
    let r = '', c = '';
    for (const p of parts) {
      const x = t.feed(p);
      r += x.reasoning;
      c += x.content;
    }
    const f = t.flush();
    r += f.reasoning;
    c += f.content;
    expect(r).toBe('我在想…');
    expect(c).toBe('你好\n在吗');
  });
  it('passes through text with < that is not a tag', () => {
    const t = new ThinkTagParser();
    const a = t.feed('a < b');
    const f = t.flush();
    expect(a.content + f.content).toBe('a < b');
  });
});

describe('parseOpenAIData', () => {
  it('reads DeepSeek reasoning_content and content', () => {
    expect(parseOpenAIData('{"choices":[{"delta":{"reasoning_content":"思考"}}]}')).toEqual({ reasoning: '思考' });
    expect(parseOpenAIData('{"choices":[{"delta":{"content":"你好"}}]}')).toEqual({ content: '你好' });
    expect(parseOpenAIData('[DONE]')).toBe('done');
    expect(parseOpenAIData('{"choices":[{"delta":{}}]}')).toBeNull();
  });
  it('reads OpenRouter reasoning and non-stream message', () => {
    expect(parseOpenAIData('{"choices":[{"delta":{"reasoning":"r"}}]}')).toEqual({ reasoning: 'r' });
    expect(parseOpenAIData('{"choices":[{"message":{"content":"全文"}}]}')).toEqual({ content: '全文' });
  });
  it('throws Chinese error on error payload', () => {
    expect(() => parseOpenAIData('{"error":{"message":"bad"}}')).toThrow(/模型返回错误/);
  });
});

describe('parseAnthropicEvent', () => {
  it('reads text and thinking deltas', () => {
    expect(parseAnthropicEvent('content_block_delta', '{"type":"content_block_delta","delta":{"type":"text_delta","text":"hi"}}')).toEqual({ content: 'hi' });
    expect(parseAnthropicEvent(undefined, '{"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"hm"}}')).toEqual({ reasoning: 'hm' });
    expect(parseAnthropicEvent('message_stop', '{"type":"message_stop"}')).toBe('done');
    expect(parseAnthropicEvent('ping', '{"type":"ping"}')).toBeNull();
  });
});

describe('parseGeminiData', () => {
  it('splits thought parts', () => {
    const d = parseGeminiData('{"candidates":[{"content":{"parts":[{"text":"想","thought":true},{"text":"说"}]}}]}');
    expect(d).toEqual({ reasoning: '想', content: '说' });
  });
});

describe('errors', () => {
  it('maps HTTP statuses to Chinese', () => {
    expect(httpErrorToChinese(401, '{"error":{"message":"invalid key"}}').message).toMatch(/API Key 无效/);
    expect(httpErrorToChinese(402, '').message).toMatch(/余额不足/);
    expect(httpErrorToChinese(429, '').message).toMatch(/太频繁/);
    expect(httpErrorToChinese(503, '').message).toMatch(/暂时不可用/);
    expect(toChineseError(new TypeError('Failed to fetch')).message).toMatch(/网络连接失败/);
  });
});

describe('normalizeTurns', () => {
  it('merges same-role turns and ensures user first', () => {
    const r = normalizeTurns([
      { role: 'assistant', content: 'hi' },
      { role: 'user', content: 'a' },
      { role: 'user', content: 'b' },
    ]);
    expect(r.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(r[2].content).toBe('a\nb');
  });
});
