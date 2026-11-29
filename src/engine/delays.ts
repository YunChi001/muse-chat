import { clamp } from '../lib/util';

/**
 * 拟人打字延迟：按字数估算“打字时间”。
 * 中文约 4~6 字/秒的手机打字速度，这里取更紧凑的值，避免等待过久。
 * speed: 1 正常，2 两倍速，0.5 慢速
 */
export function typingDelay(text: string, speed = 1, rand: () => number = Math.random): number {
  const len = [...text].length;
  const base = 380 + len * 70;
  const jitter = 0.85 + rand() * 0.3;
  return Math.round(clamp(base * jitter, 450, 3200) / Math.max(0.2, speed));
}

/** 已读后开始打字前的“反应时间” */
export function reactionDelay(speed = 1, rand: () => number = Math.random): number {
  return Math.round((350 + rand() * 650) / Math.max(0.2, speed));
}
