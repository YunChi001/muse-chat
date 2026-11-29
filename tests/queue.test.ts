import { ReplyQueue } from '../src/engine/queue';

const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

describe('ReplyQueue', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('debounces consecutive user messages into one reply', async () => {
    const run = vi.fn(async () => {});
    const q = new ReplyQueue({ debounceMs: 1000, run });
    q.userMessage();
    vi.advanceTimersByTime(500);
    q.userMessage();
    vi.advanceTimersByTime(500);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(600);
    await flush();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('typing extends the wait', async () => {
    const run = vi.fn(async () => {});
    const q = new ReplyQueue({ debounceMs: 1000, run });
    q.userMessage();
    vi.advanceTimersByTime(900);
    q.userTyping();
    vi.advanceTimersByTime(900);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    await flush();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('interrupts a running reply and restarts with new context', async () => {
    const signals: AbortSignal[] = [];
    let resolveFirst!: () => void;
    const run = vi.fn((signal: AbortSignal) => {
      signals.push(signal);
      if (signals.length === 1)
        return new Promise<void>((res) => {
          resolveFirst = res;
          signal.addEventListener('abort', () => res());
        });
      return Promise.resolve();
    });
    const states: string[] = [];
    const q = new ReplyQueue({ debounceMs: 100, run, onState: (s) => states.push(s) });
    q.userMessage();
    vi.advanceTimersByTime(100);
    await flush();
    expect(q.state).toBe('running');
    q.userMessage(); // 用户在 AI 回复时插话
    expect(signals[0].aborted).toBe(true);
    await flush();
    vi.advanceTimersByTime(100);
    await flush();
    expect(run).toHaveBeenCalledTimes(2);
    expect(signals[1].aborted).toBe(false);
    await flush();
    expect(q.state).toBe('idle');
    void resolveFirst;
  });

  it('wait mode finishes current reply then replies again', async () => {
    let finish!: () => void;
    let calls = 0;
    const run = vi.fn(() => {
      calls++;
      return calls === 1 ? new Promise<void>((res) => (finish = res)) : Promise.resolve();
    });
    const q = new ReplyQueue({ debounceMs: 50, run, mode: 'wait' });
    q.userMessage();
    vi.advanceTimersByTime(50);
    await flush();
    q.userMessage();
    expect(run).toHaveBeenCalledTimes(1);
    finish();
    await flush();
    vi.advanceTimersByTime(50);
    await flush();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('reports non-abort errors and returns to idle', async () => {
    const onError = vi.fn();
    const q = new ReplyQueue({ debounceMs: 10, run: async () => { throw new Error('boom'); }, onError });
    q.userMessage();
    vi.advanceTimersByTime(10);
    await flush();
    expect(onError).toHaveBeenCalled();
    expect(q.state).toBe('idle');
  });
});
