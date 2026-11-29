import { PROTOCOL_VERSION, type Envelope, type Peer, type Transport, type TransportStatus } from './types';

/**
 * WebSocket 传输（实验性桩实现）。
 * 已实现：连接、握手(hello)、心跳、指数退避重连、收发 JSON Envelope。
 * 未实现：服务器端（见 docs/PROTOCOL.md，可用任意 WS 服务器或 Supabase Realtime 广播频道实现）。
 */
export class WebSocketTransport implements Transport {
  readonly id = 'ws';
  readonly name = '联机（WebSocket）';
  status: TransportStatus = 'offline';
  private ws: WebSocket | null = null;
  private envListeners = new Set<(e: Envelope) => void>();
  private statusListeners = new Set<(s: TransportStatus) => void>();
  private retry = 0;
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private manualClose = false;

  constructor(private url: string, private me: Peer, private token?: string) {}

  private setStatus(s: TransportStatus) {
    this.status = s;
    for (const l of this.statusListeners) l(s);
  }

  connect(): Promise<void> {
    this.manualClose = false;
    return new Promise((resolve, reject) => {
      this.setStatus('connecting');
      let ws: WebSocket;
      try {
        ws = new WebSocket(this.url);
      } catch (e) {
        this.setStatus('error');
        reject(e);
        return;
      }
      this.ws = ws;
      ws.onopen = () => {
        this.retry = 0;
        this.setStatus('online');
        ws.send(JSON.stringify({ v: PROTOCOL_VERSION, op: 'hello', peer: this.me, token: this.token }));
        this.heartbeat = setInterval(() => ws.readyState === 1 && ws.send('{"v":1,"op":"ping"}'), 25000);
        resolve();
      };
      ws.onmessage = (ev) => {
        try {
          const env = JSON.parse(String(ev.data)) as Envelope;
          if ((env as any).v !== PROTOCOL_VERSION) return;
          for (const l of this.envListeners) l(env);
        } catch {
          /* 忽略非法帧 */
        }
      };
      ws.onerror = () => this.setStatus('error');
      ws.onclose = () => {
        if (this.heartbeat) clearInterval(this.heartbeat);
        this.setStatus('offline');
        if (!this.manualClose) {
          const wait = Math.min(30000, 1000 * 2 ** this.retry++);
          setTimeout(() => void this.connect().catch(() => {}), wait);
        }
      };
    });
  }

  async disconnect() {
    this.manualClose = true;
    this.ws?.close();
    this.ws = null;
  }

  async send(env: Envelope) {
    if (!this.ws || this.ws.readyState !== 1) throw new Error('联机服务未连接');
    this.ws.send(JSON.stringify(env));
  }

  onEnvelope(cb: (e: Envelope) => void) {
    this.envListeners.add(cb);
    return () => this.envListeners.delete(cb);
  }

  onStatus(cb: (s: TransportStatus) => void) {
    this.statusListeners.add(cb);
    return () => this.statusListeners.delete(cb);
  }
}
