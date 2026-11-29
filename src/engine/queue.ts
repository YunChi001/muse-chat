/**
 * ReplyQueue —— 非阻塞的回复调度器（每个会话一个）。
 *
 * - 用户可以连续发多条消息：每条都会重置一个短暂的“等你说完”去抖计时器，最后合并成一次回复。
 * - AI 正在回复时用户又发消息：
 *     interrupt 模式：立刻中止当前生成/尚未送达的气泡，等去抖后基于新上下文重新回复（被打断、改口）。
 *     wait 模式：让当前回复说完，再针对新消息补一轮回复。
 * - 用户正在输入（typing）时延长等待，避免抢话。
 */
export type QueueState = 'idle' | 'waiting' | 'running';
export type InterruptMode = 'interrupt' | 'wait';

export interface ReplyQueueOptions {
  debounceMs: number;
  mode?: InterruptMode;
  run: (signal: AbortSignal) => Promise<void>;
  onState?: (s: QueueState) => void;
  onError?: (e: unknown) => void;
}

export class ReplyQueue {
  private _state: QueueState = 'idle';
  private timer: ReturnType<typeof setTimeout> | null = null;
  private ctrl: AbortController | null = null;
  private current: Promise<void> | null = null;
  private again = false;
  private token = 0;
  private disposed = false;

  constructor(private opts: ReplyQueueOptions) {}

  get state() {
    return this._state;
  }

  setOptions(o: Partial<Pick<ReplyQueueOptions, 'debounceMs' | 'mode'>>) {
    Object.assign(this.opts, o);
  }

  private set(s: QueueState) {
    if (this._state !== s) {
      this._state = s;
      this.opts.onState?.(s);
    }
  }

  /** 用户发出一条新消息 */
  userMessage() {
    if (this.disposed) return;
    if (this._state === 'running') {
      if ((this.opts.mode ?? 'interrupt') === 'interrupt') {
        this.ctrl?.abort();
        this.schedule(this.opts.debounceMs);
      } else {
        this.again = true;
      }
      return;
    }
    this.schedule(this.opts.debounceMs);
  }

  /** 用户正在输入：若在等待中则顺延 */
  userTyping() {
    if (this._state === 'waiting') this.schedule(this.opts.debounceMs);
  }

  /** 立即触发一次回复（主动消息、重新生成、一起听歌等） */
  triggerNow(run?: (signal: AbortSignal) => Promise<void>) {
    if (this.disposed) return;
    if (this._state === 'running') this.ctrl?.abort();
    this.schedule(0, run);
  }

  cancel() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.again = false;
    this.ctrl?.abort();
    if (this._state === 'waiting') this.set('idle');
  }

  dispose() {
    this.cancel();
    this.disposed = true;
  }

  private schedule(ms: number, run?: (signal: AbortSignal) => Promise<void>) {
    if (this.timer) clearTimeout(this.timer);
    if (this._state !== 'running') this.set('waiting');
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.start(run);
    }, ms);
  }

  private async start(run?: (signal: AbortSignal) => Promise<void>) {
    // 等上一轮彻底收尾（被中止的生成会很快结束）
    if (this.current) {
      this.ctrl?.abort();
      try {
        await this.current;
      } catch {
        /* ignore */
      }
    }
    if (this.disposed) return;
    const my = ++this.token;
    const ctrl = new AbortController();
    this.ctrl = ctrl;
    this.again = false;
    this.set('running');
    const fn = run ?? this.opts.run;
    const p = (async () => {
      try {
        await fn(ctrl.signal);
      } catch (e) {
        if ((e as Error)?.name !== 'AbortError') this.opts.onError?.(e);
      }
    })();
    this.current = p;
    await p;
    if (my !== this.token) return; // 已有更新的一轮接管
    this.current = null;
    this.ctrl = null;
    if (this.timer) {
      this.set('waiting');
      return;
    }
    if (this.again && !this.disposed) {
      this.again = false;
      this.schedule(this.opts.debounceMs);
      return;
    }
    this.set('idle');
  }
}
