/** 个性状态（v1.3）：在线 / 忙碌 / 听歌中 / 离开 / 自定义 + emoji，可设过期时间 */
import type { UserStatus } from '../types';

export const STATUS_PRESETS: { kind: UserStatus['kind']; emoji: string; text: string }[] = [
  { kind: 'online', emoji: '🟢', text: '在线' },
  { kind: 'busy', emoji: '⛔', text: '忙碌' },
  { kind: 'music', emoji: '🎧', text: '听歌中' },
  { kind: 'away', emoji: '🌙', text: '离开' },
];

/** 过期的状态视为“在线”（纯函数，单测用） */
export function effectiveStatus(s: UserStatus | undefined, now = Date.now()): UserStatus | undefined {
  if (!s) return undefined;
  if (s.until && s.until <= now) return undefined;
  return s;
}

export function statusLine(s: UserStatus | undefined, now = Date.now()): string {
  const e = effectiveStatus(s, now);
  if (!e) return '';
  const preset = STATUS_PRESETS.find((p) => p.kind === e.kind);
  const text = e.text || preset?.text || '';
  const emoji = e.emoji || preset?.emoji || '';
  return `${emoji} ${text}`.trim();
}

export const EXPIRY_OPTIONS: [string, number][] = [
  ['不过期', 0],
  ['30 分钟', 30],
  ['1 小时', 60],
  ['4 小时', 240],
  ['今天', -1],
];

export function expiryAt(min: number, now = new Date()): number | undefined {
  if (!min) return undefined;
  if (min === -1) {
    const d = new Date(now);
    d.setHours(23, 59, 59, 0);
    return d.getTime();
  }
  return now.getTime() + min * 60000;
}
