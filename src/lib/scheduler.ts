/** 定时发送（v1.3）：到点后由 App 发出（App 需在运行中；后台时回到前台立即补发） */
import { db } from '../db';
import { uid } from './util';
import { sendUserMessage } from '../engine/chatEngine';

export async function scheduleMessage(convId: string, content: string, at: number) {
  await db.scheduled.put({ id: uid('sch_'), convId, content, at });
}

/** “21:30” / “30分钟后” / “明天 8:00” → 时间戳（复用提醒的时间解析） */
export { parseWhen } from '../engine/actions';

async function tick() {
  const due = await db.scheduled.where('at').belowOrEqual(Date.now()).toArray();
  for (const s of due) {
    await db.scheduled.delete(s.id);
    await sendUserMessage(s.convId, { type: 'text', content: s.content });
  }
}

let timer: ReturnType<typeof setInterval> | null = null;
export function startScheduler() {
  if (timer) return;
  timer = setInterval(() => void tick(), 15000);
  document.addEventListener('visibilitychange', () => !document.hidden && void tick());
  void tick();
}
export const _uidForTest = uid;
