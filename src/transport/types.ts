/**
 * Transport —— 消息传输抽象层。
 * 现在：LocalTransport 把消息交给本地 ChatEngine（AI 角色在本机运行）。
 * 将来：WebSocketTransport / Supabase Realtime 适配器把同样的 Envelope 发往服务器，
 * 让真人好友、其他人的 AI 角色加入同一个会话。协议详见 docs/PROTOCOL.md。
 */
import type { Attachment, Message, MsgType, MusicInfo } from '../types';

export const PROTOCOL_VERSION = 1;

export interface Peer {
  id: string; // 全局唯一：user:<uuid> 或 ai:<owner>/<characterId>
  kind: 'human' | 'ai';
  name: string;
  avatar?: string;
}

export type Envelope =
  | { v: 1; op: 'hello'; peer: Peer; token?: string }
  | { v: 1; op: 'join'; room: string; peer: Peer }
  | { v: 1; op: 'leave'; room: string; peerId: string }
  | {
      v: 1;
      op: 'message';
      room: string;
      id: string;
      from: string;
      type: MsgType;
      content: string;
      image?: string;
      music?: MusicInfo;
      /** v1.3 媒体：图片/视频/语音/文件。远端只能用 url（mediaId 是本机 key，发送前去掉）；thumb 为 ≤320px 缩略图 */
      attachments?: Attachment[];
      /** v1.3 引用回复 */
      quote?: Message['quote'];
      ts: number;
    }
  | { v: 1; op: 'typing'; room: string; from: string; typing: boolean }
  | { v: 1; op: 'read'; room: string; from: string; upTo: string }
  | { v: 1; op: 'presence'; room: string; peers: Peer[] }
  | { v: 1; op: 'error'; code: string; message: string };

export type TransportStatus = 'offline' | 'connecting' | 'online' | 'error';

export interface Transport {
  readonly id: string;
  readonly name: string;
  readonly status: TransportStatus;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  send(env: Envelope): Promise<void>;
  onEnvelope(cb: (env: Envelope) => void): () => void;
  onStatus(cb: (s: TransportStatus) => void): () => void;
}
