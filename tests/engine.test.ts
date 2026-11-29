import { seedIfEmpty, db } from '../src/db';
import { useChat } from '../src/store/chat';
import { useSettings } from '../src/store/settings';
import { generateTurn, sendUserMessage } from '../src/engine/chatEngine';

function sseResponse(chunks: string[]) {
  const enc = new TextEncoder();
  const body = new ReadableStream({
    start(ctrl) {
      for (const c of chunks) ctrl.enqueue(enc.encode(c));
      ctrl.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}
const delta = (d: object) => `data: ${JSON.stringify({ choices: [{ delta: d }] })}\n\n`;

describe('ChatEngine end-to-end (mocked DeepSeek stream)', () => {
  beforeAll(async () => {
    await seedIfEmpty();
    await useSettings.getState().load();
    useSettings.getState().set({ typingSpeed: 50, activePreset: 'deepseek', doubleText: false, autoMemory: false, sense: false, haptics: false });
    useSettings.getState().setProvider('deepseek', { apiKey: 'sk-test', model: 'deepseek-reasoner' });
    await useChat.getState().loadAll();
  });

  it('streams reasoning into a thought block and splits content into bubbles', async () => {
    const fetchMock = vi.fn(async () =>
      sseResponse([delta({ reasoning_content: '宝贝说没什么。' }), delta({ reasoning_content: '她情绪不太对。' }), delta({ content: '没什么' }), delta({ content: '\n她情绪好像不太对' }), delta({ content: '<remember>最近有点累</remember>' }), 'data: [DONE]\n\n']),
    );
    vi.stubGlobal('fetch', fetchMock);
    const convId = 'c_muse';
    await useChat.getState().loadMessages(convId);
    await sendUserMessage(convId, { type: 'text', content: '在吗' }, { reply: false });
    const n = await generateTurn(convId, 'muse', new AbortController().signal);
    expect(n).toBe(2);
    const msgs = useChat.getState().messages[convId];
    const ai = msgs.filter((m) => m.senderId === 'muse').slice(-2);
    expect(ai.map((m) => m.content)).toEqual(['没什么', '她情绪好像不太对']);
    expect(ai[0].thought?.text).toBe('宝贝说没什么。她情绪不太对。');
    expect(ai[0].thought?.source).toBe('reasoning');
    expect(ai[0].thought?.steps?.some((s) => s.label.includes('最近有点累'))).toBe(true);
    const mem = await db.memories.where('characterId').equals('muse').toArray();
    expect(mem.some((m) => m.content === '最近有点累')).toBe(true);
    // 请求体：系统提示 + 用户消息，stream=true
    const body = JSON.parse((fetchMock.mock.calls[0] as any)[1].body);
    expect(body.stream).toBe(true);
    expect(body.messages[0].role).toBe('system');
    expect(body.model).toBe('deepseek-reasoner');
    expect(useChat.getState().live[convId]).toBeNull();
  });

  it('reports a Chinese error on 401', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"error":{"message":"Authentication Fails"}}', { status: 401 })));
    await expect(generateTurn('c_muse', 'muse', new AbortController().signal)).rejects.toThrow(/API Key 无效/);
    expect(useChat.getState().live['c_muse']).toBeNull();
  });

  it('aborting mid-stream keeps delivered bubbles and stops', async () => {
    const ctrl = new AbortController();
    const enc = new TextEncoder();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_u: string, init: RequestInit) => {
        const body = new ReadableStream({
          start(c) {
            c.enqueue(enc.encode(delta({ content: '第一句\n' })));
            init.signal?.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError')));
          },
        });
        return new Response(body, { status: 200 });
      }),
    );
    const before = useChat.getState().messages['c_muse'].length;
    const p = generateTurn('c_muse', 'muse', ctrl.signal);
    await new Promise((r) => setTimeout(r, 50));
    ctrl.abort();
    await expect(p).rejects.toThrow();
    const after = useChat.getState().messages['c_muse'];
    expect(after.length).toBe(before + 1);
    expect(after[after.length - 1].content).toBe('第一句');
  });
});
