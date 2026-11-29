import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { db } from '../db';
import type { Reminder } from '../types';
import { create } from 'zustand';

/** 应用内横幅（参考 93202 的通知样式） */
export interface BannerData {
  id: number;
  title: string;
  body: string;
  avatar?: string;
  convId?: string;
}
export const useBanner = create<{ banner: BannerData | null; show: (b: Omit<BannerData, 'id'>) => void; hide: () => void }>((set) => ({
  banner: null,
  show: (b) => {
    const id = Date.now();
    set({ banner: { ...b, id } });
    setTimeout(() => set((s) => (s.banner?.id === id ? { banner: null } : {})), 4200);
  },
  hide: () => set({ banner: null }),
}));

let permAsked = false;
export async function ensureNotifyPermission(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    const st = await LocalNotifications.checkPermissions();
    if (st.display === 'granted') return true;
    if (permAsked) return false;
    permAsked = true;
    const r = await LocalNotifications.requestPermissions();
    return r.display === 'granted';
  } catch {
    return false;
  }
}

let nid = 1000;
/** 立即发一条系统通知（App 在后台时用） */
export async function notifyNow(title: string, body: string, extra?: Record<string, string>) {
  if (!(await ensureNotifyPermission())) return;
  try {
    await LocalNotifications.schedule({ notifications: [{ id: nid++, title, body, extra, schedule: { at: new Date(Date.now() + 300), allowWhileIdle: true } }] });
  } catch {
    /* ignore */
  }
}

/** 给提醒排一个系统通知；返回通知 id */
export async function scheduleReminder(r: Reminder, who: string): Promise<number | undefined> {
  if (!(await ensureNotifyPermission())) return undefined;
  const id = Math.floor(r.at / 1000) % 2000000000;
  try {
    await LocalNotifications.schedule({
      notifications: [{ id, title: who ? `${who} 提醒你` : '提醒', body: r.title, schedule: { at: new Date(r.at), allowWhileIdle: true }, extra: { reminderId: r.id } }],
    });
    return id;
  } catch {
    return undefined;
  }
}

export async function cancelReminderNotif(r: Reminder) {
  if (!Capacitor.isNativePlatform() || r.notifId == null) return;
  try {
    await LocalNotifications.cancel({ notifications: [{ id: r.notifId }] });
  } catch {
    /* ignore */
  }
}

/** 前台轮询：到点的提醒弹横幅 */
const fired = new Set<string>();
export function startReminderLoop(nameOf: (id?: string) => string) {
  const tick = async () => {
    const now = Date.now();
    const due = await db.reminders.where('at').between(now - 60000, now).toArray();
    for (const r of due) {
      if (r.done || fired.has(r.id)) continue;
      fired.add(r.id);
      useBanner.getState().show({ title: r.characterId ? `${nameOf(r.characterId)} 的提醒` : '提醒', body: r.title });
    }
  };
  const t = setInterval(() => void tick(), 15000);
  void tick();
  return () => clearInterval(t);
}
