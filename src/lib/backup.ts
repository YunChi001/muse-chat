import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { db } from '../db';

export const BACKUP_VERSION = 1;

export interface BackupFile {
  app: 'muse-chat';
  version: number;
  exportedAt: number;
  tables: Record<string, unknown[]>;
}

const TABLES = ['characters', 'conversations', 'messages', 'memories', 'diaries', 'reminders', 'stickers', 'kv'] as const;

export async function buildBackup(): Promise<BackupFile> {
  const tables: Record<string, unknown[]> = {};
  for (const t of TABLES) tables[t] = await (db as any)[t].toArray();
  // 只导出网络歌曲（本地音频体积太大）
  tables.tracks = (await db.tracks.toArray()).filter((t) => t.source === 'url').map(({ blob: _b, ...rest }) => rest);
  return { app: 'muse-chat', version: BACKUP_VERSION, exportedAt: Date.now(), tables };
}

export function validateBackup(data: any): asserts data is BackupFile {
  if (!data || data.app !== 'muse-chat' || typeof data.tables !== 'object') throw new Error('不是有效的 Muse 备份文件');
  if (data.version > BACKUP_VERSION) throw new Error('备份来自更新版本的 App，请先升级');
  for (const k of Object.keys(data.tables)) if (!Array.isArray(data.tables[k])) throw new Error(`备份数据损坏：${k}`);
}

export async function exportBackup(): Promise<string> {
  const data = await buildBackup();
  const json = JSON.stringify(data);
  const d = new Date();
  const name = `muse-backup-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${d.getHours()}${d.getMinutes()}.json`;
  if (Capacitor.isNativePlatform()) {
    const r = await Filesystem.writeFile({ path: name, data: json, directory: Directory.Cache, encoding: Encoding.UTF8 });
    try {
      await Share.share({ title: 'Muse 备份', files: [r.uri], dialogTitle: '保存或发送备份文件' });
    } catch {
      /* 用户取消分享 */
    }
    return name;
  }
  const blob = new Blob([json], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  return name;
}

export async function importBackup(text: string) {
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('文件不是合法的 JSON');
  }
  validateBackup(data);
  await db.transaction('rw', [...TABLES.map((t) => (db as any)[t]), db.tracks], async () => {
    for (const t of TABLES) {
      const rows = data.tables[t];
      if (!rows) continue;
      await (db as any)[t].clear();
      await (db as any)[t].bulkPut(rows);
    }
    if (data.tables.tracks) {
      const urlTracks = await db.tracks.filter((t) => t.source === 'url').primaryKeys();
      await db.tracks.bulkDelete(urlTracks);
      await db.tracks.bulkPut(data.tables.tracks as any);
    }
  });
}
