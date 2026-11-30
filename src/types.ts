// 核心数据模型 —— 所有持久化实体都在这里定义

export type MsgType = 'text' | 'image' | 'sticker' | 'music' | 'system';
export type MsgStatus = 'sending' | 'sent' | 'read' | 'error';

export interface Thought {
  text: string;
  /** 思考耗时（毫秒） */
  ms: number;
  /** 来源：模型原生 reasoning 或 <think> 标签 */
  source: 'reasoning' | 'tag';
  /** 工具/动作步骤，如 ♪ 听歌、⏰ 定提醒 */
  steps?: { icon: string; label: string }[];
  /** 思考轮数：每执行一批工具后模型继续思考算一轮（参考 93198 “↯ 思考 3 轮”） */
  rounds?: number;
  /** 本轮的工具调用日志（tools 面板，参考 93196） */
  tools?: ToolCall[];
}

export interface ToolCall {
  /** 工具名，如 set_reminder / now_playing / device_sense */
  name: string;
  /** 中文短标签，用于状态条 “调用工具中 · 查岗、看位置” */
  label: string;
  /** JSON 字符串 */
  args: string;
  result: string;
  ok: boolean;
  at: number;
}

export interface MusicInfo {
  trackId?: string;
  title: string;
  artist: string;
  cover?: string;
}

export interface Message {
  id: string;
  convId: string;
  /** 'me' 表示用户；其他为角色 id；'system' 为系统消息 */
  senderId: string;
  type: MsgType;
  content: string;
  thought?: Thought;
  music?: MusicInfo;
  /** 图片 dataURL */
  image?: string;
  createdAt: number;
  status: MsgStatus;
  error?: string;
  /** 同一轮 AI 回复的多条气泡共享 turnId */
  turnId?: string;
  /** 引用回复 */
  quote?: { id: string; text: string; name: string };
}

export interface Character {
  id: string;
  name: string;
  /** dataURL 或内置头像 key（preset:xxx） */
  avatar: string;
  persona: string;
  style: string;
  relationship: string;
  examples: string;
  greeting: string;
  /** 可选：此角色使用的模型（覆盖全局） */
  model?: string;
  builtin?: boolean;
  createdAt: number;
  /** 小屋好感度 */
  affection?: number;
}

export interface Conversation {
  id: string;
  title: string;
  kind: 'single' | 'group';
  memberIds: string[];
  pinned?: boolean;
  updatedAt: number;
  lastPreview: string;
  unread: number;
  background?: string;
  /** 记忆提取进度：上次提取到的消息时间 */
  memoryCursor?: number;
}

export interface MemoryItem {
  id: string;
  characterId: string;
  kind: 'fact' | 'summary';
  content: string;
  createdAt: number;
  updatedAt: number;
}

export interface DiaryEntry {
  id: string;
  characterId: string;
  /** diary 日记 / letter 写给用户的信 */
  kind?: 'diary' | 'letter';
  title?: string;
  content: string;
  mood: string;
  createdAt: number;
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  source: 'local' | 'url';
  url?: string;
  blob?: Blob;
  cover?: string;
  lrc?: string;
  duration?: number;
  liked?: boolean;
  addedAt: number;
}

export interface LyricNote {
  id: string;
  text: string;
  title: string;
  artist: string;
  note?: string;
  createdAt: number;
}

export interface KV {
  key: string;
  value: unknown;
}

export interface Reminder {
  id: string;
  title: string;
  /** 触发时间戳 */
  at: number;
  kind: 'schedule' | 'reminder' | 'alarm';
  /** 由哪个角色创建（空为用户自己） */
  characterId?: string;
  done?: boolean;
  createdAt: number;
  notifId?: number;
}

export interface Sticker {
  id: string;
  name: string;
  image: string;
  createdAt: number;
}
