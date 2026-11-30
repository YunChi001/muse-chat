import Dexie, { type Table } from 'dexie';
import type { Character, Conversation, DiaryEntry, KV, MediaBlob, MemoryItem, Message, Reminder, SavedItem, ScheduledMsg, Sticker, Track } from './types';
import { DEFAULT_CHARACTER } from './engine/prompt';
import { splitBubbles } from './engine/bubbleSplitter';
import { uid } from './lib/util';

export class MuseDB extends Dexie {
  characters!: Table<Character, string>;
  conversations!: Table<Conversation, string>;
  messages!: Table<Message, string>;
  memories!: Table<MemoryItem, string>;
  diaries!: Table<DiaryEntry, string>;
  tracks!: Table<Track, string>;
  kv!: Table<KV, string>;
  reminders!: Table<Reminder, string>;
  stickers!: Table<Sticker, string>;
  media!: Table<MediaBlob, string>;
  saved!: Table<SavedItem, string>;
  scheduled!: Table<ScheduledMsg, string>;

  constructor() {
    super('muse-chat');
    this.version(1).stores({
      characters: 'id, createdAt',
      conversations: 'id, updatedAt',
      messages: 'id, convId, [convId+createdAt], createdAt',
      memories: 'id, characterId, kind, updatedAt',
      diaries: 'id, characterId, createdAt',
      tracks: 'id, addedAt',
      kv: 'key',
      reminders: 'id, at',
      stickers: 'id, name',
    });
    // v1.3：媒体二进制 / 收藏 / 定时发送；表情包按包与最近使用排序
    this.version(2).stores({
      stickers: 'id, name, pack, usedAt',
      media: 'id, createdAt',
      saved: 'id, savedAt',
      scheduled: 'id, at',
    });
  }
}

export const db = new MuseDB();

export async function kvGet<T>(key: string, fallback: T): Promise<T> {
  const row = await db.kv.get(key);
  return (row?.value as T) ?? fallback;
}

export async function kvSet(key: string, value: unknown) {
  await db.kv.put({ key, value });
}

/** 首次启动：写入默认角色和一段开场白 */
export async function seedIfEmpty() {
  const count = await db.characters.count();
  if (count > 0) return;
  const now = Date.now();
  await db.characters.put({ ...DEFAULT_CHARACTER, createdAt: now });
  const convId = `c_${DEFAULT_CHARACTER.id}`;
  const lines = splitBubbles(DEFAULT_CHARACTER.greeting);
  await db.conversations.put({
    id: convId,
    title: DEFAULT_CHARACTER.name,
    kind: 'single',
    memberIds: [DEFAULT_CHARACTER.id],
    updatedAt: now,
    lastPreview: lines[lines.length - 1] ?? '',
    unread: lines.length,
    pinned: true,
  });
  const turnId = uid('t_');
  await db.messages.bulkPut(
    lines.map((content, i) => ({
      id: uid('m_'),
      convId,
      senderId: DEFAULT_CHARACTER.id,
      type: 'text' as const,
      content,
      createdAt: now + i,
      status: 'sent' as const,
      turnId,
    })),
  );
}
