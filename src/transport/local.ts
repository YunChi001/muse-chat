import type { Envelope, Transport, TransportStatus } from './types';
import { sendUserMessage, notifyTyping } from '../engine/chatEngine';

/** 本地传输：所有 AI 角色在本机运行，消息直接交给 ChatEngine */
export class LocalTransport implements Transport {
  readonly id = 'local';
  readonly name = '本机 AI';
  status: TransportStatus = 'online';
  private listeners = new Set<(e: Envelope) => void>();

  async connect() {}
  async disconnect() {}

  async send(env: Envelope) {
    if (env.op === 'message') {
      await sendUserMessage(env.room, { type: env.type, content: env.content, image: env.image, music: env.music });
    } else if (env.op === 'typing' && env.typing) {
      notifyTyping(env.room);
    }
    for (const l of this.listeners) l(env);
  }

  onEnvelope(cb: (e: Envelope) => void) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  onStatus(cb: (s: TransportStatus) => void) {
    cb(this.status);
    return () => {};
  }
}
