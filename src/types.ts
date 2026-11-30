// 核心数据模型 —— 所有持久化实体都在这里定义

export type MsgType = 'text' | 'image' | 'sticker' | 'music' | 'system' | 'media' | 'voice' | 'file';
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

/** v1.3 媒体附件：二进制存 IndexedDB（media 表），消息里只存元数据 + 小缩略图 */
export interface Attachment {
  id: string;
  kind: 'image' | 'video' | 'audio' | 'file';
  name: string;
  mime: string;
  size: number;
  /** media 表的 key（本机）；中继/联机收到的远端附件用 url */
  mediaId?: string;
  url?: string;
  /** 小缩略图 dataURL（图片 / 视频首帧，≤ 320px） */
  thumb?: string;
  width?: number;
  height?: number;
  /** 秒 */
  duration?: number;
  /** 语音波形（0–1，约 48 个点） */
  waveform?: number[];
  /** 语音转写（服务商支持时） */
  transcript?: string;
}

export interface UserStatus {
  /** online 在线 / busy 忙碌 / music 听歌中 / custom 自定义 */
  kind: 'online' | 'busy' | 'music' | 'custom' | 'away';
  emoji?: string;
  text?: string;
  /** 过期时间戳，过期后回到“在线” */
  until?: number;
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
  /** v1.3 媒体附件（type = media / voice / file） */
  attachments?: Attachment[];
  /** 撤回 */
  recalled?: boolean;
  /** 编辑时间 */
  editedAt?: number;
  /** 表情回应：emoji → 发送者 id 列表 */
  reactions?: Record<string, string[]>;
  /** 转发来源 */
  forwardedFrom?: string;
  /** 群聊 @ 的角色 id */
  mentions?: string[];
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
  /** v1.3 个性签名 */
  signature?: string;
  /** v1.3 状态（AI 可用 <status> 标签自己改） */
  status?: UserStatus;
  /** v1.3 通过邀请码/手动桥接加入的外部 Agent（不需要 API Key） */
  agent?: AgentLink;
}

export interface AgentLink {
  kind: 'relay' | 'manual';
  /** 房间码（随机密钥） */
  room?: string;
  /** 中继服务器，默认 https://ntfy.sh */
  base?: string;
  /** 已收到的最后一条中继消息 id（断线重连从这里继续） */
  since?: string;
  /** 已经发给 Agent 的最后一条消息时间 */
  sentUpTo?: number;
  joinedAt?: number;
  lastSeen?: number;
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
  /** v1.3 免打扰 */
  muted?: boolean;
  /** v1.3 草稿 */
  draft?: string;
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
  /** v1.3 所属表情包（空 = 我的表情） */
  pack?: string;
  tags?: string[];
  fav?: boolean;
  usedAt?: number;
}

/** v1.3 媒体二进制 */
export interface MediaBlob {
  id: string;
  blob: Blob;
  mime: string;
  name: string;
  size: number;
  createdAt: number;
}

/** v1.3 收藏的消息 */
export interface SavedItem {
  id: string;
  message: Message;
  from: string;
  savedAt: number;
}

/** v1.3 定时发送 */
export interface ScheduledMsg {
  id: string;
  convId: string;
  content: string;
  at: number;
}
