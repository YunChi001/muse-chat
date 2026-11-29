import { useSettings } from '../store/settings';
import { useChat } from '../store/chat';
import { validateConfig } from '../providers';
import { writeDiary } from './memory';
import { DEFAULT_CHARACTER_ID } from './prompt';

/** 每天自动让主角色写一篇日记（需已配置模型，且距上次 > 20 小时，且今天聊过天） */
export async function maybeAutoDiary() {
  const s = useSettings.getState();
  if (Date.now() - s.lastDiaryAt < 20 * 3600 * 1000) return;
  if (validateConfig(s.providerConfig())) return;
  const chat = useChat.getState();
  const id = chat.characters[DEFAULT_CHARACTER_ID] ? DEFAULT_CHARACTER_ID : Object.keys(chat.characters)[0];
  const conv = chat.conversations.find((c) => c.kind === 'single' && c.memberIds[0] === id);
  if (!id || !conv || Date.now() - conv.updatedAt > 24 * 3600 * 1000) return;
  try {
    await writeDiary(id);
  } catch {
    /* 静默失败，下次再试 */
  }
}
