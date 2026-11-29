import { LocalTransport } from './local';
export * from './types';
export { WebSocketTransport } from './websocket';

/** 当前使用的传输层（v1 仅本地） */
export const transport = new LocalTransport();
