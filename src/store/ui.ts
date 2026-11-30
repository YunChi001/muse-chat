import { create } from 'zustand';

export type Tab = 'chats' | 'contacts' | 'home' | 'moments' | 'me';
export type RouteName =
  | 'chat'
  | 'character-edit'
  | 'memory'
  | 'music'
  | 'settings-model'
  | 'settings-appearance'
  | 'settings-chat'
  | 'backup'
  | 'about'
  | 'group-new'
  | 'network'
  | 'call'
  | 'profile'
  | 'glass-studio'
  | 'saved'
  | 'invite-agent';

export interface Route {
  name: RouteName;
  params?: Record<string, any>;
  key: string;
}

export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'error' | 'success';
}

export interface DialogReq {
  id: number;
  title: string;
  message?: string;
  input?: { placeholder?: string; value?: string; multiline?: boolean };
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
  resolve: (v: string | boolean | null) => void;
}

interface UIStore {
  tab: Tab;
  stack: Route[];
  overlays: { id: number; close: () => void }[];
  toasts: Toast[];
  dialog: DialogReq | null;
  ripple: { x: number; y: number; bg: string; seq: number } | null;
  /** 共享元素过渡：会话列表头像相对标题栏头像的位移与缩放 */
  openFrom: { x: number; y: number; s: number } | null;
  setTab: (t: Tab) => void;
  push: (name: RouteName, params?: Record<string, any>) => void;
  /** 平板双栏下从左栏打开：替换右栏内容 */
  open: (name: RouteName, params?: Record<string, any>) => void;
  pop: () => void;
  pushOverlay: (close: () => void) => number;
  removeOverlay: (id: number) => void;
  back: () => boolean;
  toast: (text: string, kind?: Toast['kind']) => void;
  confirm: (title: string, message?: string, danger?: boolean) => Promise<boolean>;
  prompt: (title: string, opts?: { placeholder?: string; value?: string; multiline?: boolean; message?: string }) => Promise<string | null>;
}

let seq = 1;

export const useUI = create<UIStore>((set, get) => ({
  tab: 'chats',
  stack: [],
  overlays: [],
  toasts: [],
  dialog: null,
  ripple: null,
  openFrom: null,
  setTab: (tab) => set({ tab }),
  push: (name, params) => set((s) => ({ stack: [...s.stack, { name, params, key: `${name}-${seq++}` }] })),
  open: (name, params) => set({ stack: [{ name, params, key: `${name}-${seq++}` }] }),
  pop: () => set((s) => ({ stack: s.stack.slice(0, -1) })),
  pushOverlay: (close) => {
    const id = seq++;
    set((s) => ({ overlays: [...s.overlays, { id, close }] }));
    return id;
  },
  removeOverlay: (id) => set((s) => ({ overlays: s.overlays.filter((o) => o.id !== id) })),
  back: () => {
    const s = get();
    if (s.dialog) {
      s.dialog.resolve(s.dialog.input ? null : false);
      set({ dialog: null });
      return true;
    }
    const top = s.overlays[s.overlays.length - 1];
    if (top) {
      top.close();
      set({ overlays: s.overlays.slice(0, -1) });
      return true;
    }
    if (s.stack.length) {
      set({ stack: s.stack.slice(0, -1) });
      return true;
    }
    if (s.tab !== 'chats') {
      set({ tab: 'chats' });
      return true;
    }
    return false;
  },
  toast: (text, kind = 'info') => {
    const id = seq++;
    set((s) => ({ toasts: [...s.toasts.slice(-2), { id, text, kind }] }));
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), kind === 'error' ? 4200 : 2600);
  },
  confirm: (title, message, danger) =>
    new Promise((resolve) => set({ dialog: { id: seq++, title, message, danger, resolve: (v) => resolve(!!v) } })),
  prompt: (title, opts = {}) =>
    new Promise((resolve) =>
      set({
        dialog: {
          id: seq++,
          title,
          message: opts.message,
          input: { placeholder: opts.placeholder, value: opts.value, multiline: opts.multiline },
          resolve: (v) => resolve(typeof v === 'string' ? v : null),
        },
      }),
    ),
}));

export const toast = (text: string, kind?: Toast['kind']) => useUI.getState().toast(text, kind);
