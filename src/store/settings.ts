import { create } from 'zustand';
import { kvGet, kvSet } from '../db';
import { getPreset, type ProviderConfig } from '../providers';
import type { InterruptMode } from '../engine/queue';
import { clampTune, DEFAULT_TUNE, type GlassTune } from '../glass/tune';
import type { UserStatus } from '../types';

export type BubbleStyle = 'solid' | 'glass' | 'outline' | 'notail';
/** 玻璃材质档位：auto 按设备性能在 full / lite 间选择 */
export type GlassMode = 'auto' | 'full' | 'lite' | 'off';

export interface ProviderSlot {
  apiKey: string;
  baseUrl: string;
  model: string;
}

export interface Settings {
  activePreset: string;
  providers: Record<string, ProviderSlot>;
  temperature: number;
  maxTokens: number;
  contextSize: number;

  userName: string;
  userAvatar: string;

  replyMode: 'human' | 'stream';
  typingSpeed: number;
  interruptMode: InterruptMode;
  debounceMs: number;
  maxBubbleLen: number;
  doubleText: boolean;
  proactiveMinutes: number;
  innerThoughts: boolean;
  showThoughts: boolean;
  autoMemory: boolean;
  vision: boolean;
  readReceipts: boolean;
  haptics: boolean;
  groupMaxResponders: number;

  theme: string;
  bubbleStyle: BubbleStyle;
  glass: GlassMode;
  /** 设置结构版本，用于一次性迁移 */
  settingsRev: number;
  bubbleRadius: number;
  fontSize: number;
  bgImage: string;
  bgBlur: number;
  bgDim: number;

  listenTogether: boolean;
  lastDiaryAt: number;
  /** 纪念日（在一起的第一天） */
  anniversary: number;
  /** 拍一拍文案，如 “拍了拍 Dawn 的脑袋” */
  nudgeText: string;
  avatarEveryBubble: boolean;
  moodLine: string;
  notifyInBackground: boolean;
  sense: boolean;
  ttsRate: number;
  /** 思考标记样式：pill “✦ Thinking 2.8s” / meta “↯ 思考 3 轮 2✿”（参考 93198 93204） */
  thoughtStyle: 'pill' | 'meta';
  /** v1.3 玻璃工坊参数 */
  glassTune: GlassTune;
  /** 边光自适应：根据背景各处明暗实时调整边缘光 */
  rimAdaptive: boolean;
  /** 全局背景：'' 跟随主题；背景库 id；'custom' = 相册照片（bgImage） */
  bgId: string;
  /** Agent 中继服务器（ntfy 兼容），默认 https://ntfy.sh */
  relayBase: string;
  /** v1.3 我的状态 */
  userStatus?: UserStatus;
}

export const DEFAULT_SETTINGS: Settings = {
  activePreset: 'deepseek',
  providers: {},
  temperature: 0.9,
  maxTokens: 800,
  contextSize: 40,
  userName: '你',
  userAvatar: 'preset:user',
  replyMode: 'human',
  typingSpeed: 1,
  interruptMode: 'interrupt',
  debounceMs: 1400,
  maxBubbleLen: 60,
  doubleText: true,
  proactiveMinutes: 0,
  innerThoughts: true,
  showThoughts: true,
  autoMemory: true,
  vision: false,
  readReceipts: true,
  haptics: true,
  groupMaxResponders: 2,
  theme: 'lavender',
  bubbleStyle: 'glass',
  glass: 'auto',
  settingsRev: 3,
  bubbleRadius: 24,
  fontSize: 15,
  bgImage: '',
  bgBlur: 0,
  bgDim: 0.15,
  listenTogether: false,
  lastDiaryAt: 0,
  anniversary: 0,
  nudgeText: '拍了拍',
  avatarEveryBubble: true,
  moodLine: 'Grey mood',
  notifyInBackground: true,
  sense: true,
  ttsRate: 1,
  thoughtStyle: 'pill',
  glassTune: DEFAULT_TUNE,
  rimAdaptive: true,
  bgId: '',
  relayBase: 'https://ntfy.sh',
  userStatus: undefined,
};

interface SettingsStore extends Settings {
  loaded: boolean;
  load: () => Promise<void>;
  set: (patch: Partial<Settings>) => void;
  setProvider: (presetId: string, patch: Partial<ProviderSlot>) => void;
  providerConfig: (modelOverride?: string) => ProviderConfig;
  slot: (presetId?: string) => ProviderSlot;
  replaceAll: (s: Partial<Settings>) => void;
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
function persist(s: Settings) {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const { ...plain } = s as any;
    delete plain.loaded;
    for (const k of Object.keys(plain)) if (typeof plain[k] === 'function') delete plain[k];
    void kvSet('settings', plain);
  }, 250);
}

/** v1.0 → v1.1：旧默认“实心气泡”迁移为玻璃气泡（v1.1 全局玻璃材质） */
export function migrateSettings(saved: Partial<Settings>): Partial<Settings> {
  const out = { ...saved };
  if ((out.settingsRev ?? 1) < 2) {
    if (!out.bubbleStyle || out.bubbleStyle === 'solid') out.bubbleStyle = 'glass';
    out.settingsRev = 2;
  }
  if ((out.settingsRev ?? 1) < 3) {
    // v1.2 → v1.3：自定义聊天背景升级为“全局背景 · 相册照片”
    if (out.bgImage && !out.bgId) out.bgId = 'custom';
    out.settingsRev = 3;
  }
  out.glassTune = clampTune(out.glassTune as any);
  delete (out as any).musicIsland;
  return out;
}

/** auto 档：低内存 / 少核设备、或不支持 backdrop-filter 时用轻量玻璃 */
export function resolveGlass(mode: GlassMode, env: { cores?: number; memory?: number; backdrop?: boolean; android?: boolean } = {}): 'full' | 'lite' | 'off' {
  if (mode !== 'auto') return mode;
  if (env.backdrop === false) return 'lite';
  // v1.3：Android WebView 上大量 backdrop-filter 是掉帧主因（真机反馈），自动档一律走轻量；想要全玻璃可手动选
  if (env.android) return 'lite';
  if ((env.memory && env.memory <= 3) || (env.cores && env.cores <= 4)) return 'lite';
  return 'full';
}

export function pickSettings(s: SettingsStore): Settings {
  const out: any = {};
  for (const k of Object.keys(DEFAULT_SETTINGS)) out[k] = (s as any)[k];
  return out;
}

export const useSettings = create<SettingsStore>((set, get) => ({
  ...DEFAULT_SETTINGS,
  loaded: false,
  load: async () => {
    const saved = await kvGet<Partial<Settings>>('settings', {});
    set({ ...DEFAULT_SETTINGS, ...migrateSettings(saved), loaded: true });
  },
  set: (patch) => {
    if (patch.glassTune) patch = { ...patch, glassTune: clampTune(patch.glassTune) };
    set(patch);
    persist(pickSettings(get()));
  },
  replaceAll: (s) => {
    set({ ...DEFAULT_SETTINGS, ...migrateSettings(s) });
    persist(pickSettings(get()));
  },
  slot: (presetId) => {
    const id = presetId ?? get().activePreset;
    const p = getPreset(id);
    const saved = get().providers[id];
    return {
      apiKey: saved?.apiKey ?? '',
      baseUrl: saved?.baseUrl || p.baseUrl,
      model: saved?.model || p.models[0] || '',
    };
  },
  setProvider: (presetId, patch) => {
    const cur = get().slot(presetId);
    const providers = { ...get().providers, [presetId]: { ...cur, ...patch } };
    set({ providers });
    persist(pickSettings(get()));
  },
  providerConfig: (modelOverride) => {
    const s = get();
    const p = getPreset(s.activePreset);
    const slot = s.slot();
    return {
      presetId: p.id,
      kind: p.kind,
      baseUrl: slot.baseUrl,
      apiKey: slot.apiKey,
      model: modelOverride?.trim() || slot.model,
      temperature: s.temperature,
      maxTokens: s.maxTokens,
    };
  },
}));
