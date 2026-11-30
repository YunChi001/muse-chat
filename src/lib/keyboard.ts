/**
 * 软键盘处理（v1.3 真机修复）。
 *
 * v1.2 的问题：Keyboard 插件 resize:native 把 WebView 收缩了一次，SystemBars 又把输入法高度注入到
 * --safe-area-inset-bottom（输入栏 padding-bottom 用它），等于键盘高度被算了两遍 → 输入栏被顶到屏幕顶部、
 * 中间一大片空白、消息列表高度为 0。
 *
 * 现在：
 *  - 原生：窗口 adjustResize（SystemBars 负责把 WebView 收到键盘上方），Keyboard 插件 resize:none。
 *  - 键盘打开时 html.kb-open：底部安全区归零（--sab: 0），隐藏标签栏 / 悬浮播放器等底部固定 UI。
 *  - 若 WebView 没被收缩（键盘悬浮覆盖，或某些 ROM），用 visualViewport 算出被遮挡高度写进 --kb，
 *    .app 的 bottom 让出这段距离，输入栏仍紧贴键盘上沿。
 */
import { Capacitor } from '@capacitor/core';

type Listener = (open: boolean) => void;
const listeners = new Set<Listener>();
let open = false;
let nativeOpen = false;
let baseline = 0;

export const isKeyboardOpen = () => open;
export function onKeyboard(cb: Listener) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function editableFocused() {
  const a = document.activeElement as HTMLElement | null;
  if (!a) return false;
  return a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !['range', 'checkbox', 'radio', 'button', 'file', 'color'].includes((a as HTMLInputElement).type)) || a.isContentEditable;
}

/** 纯函数：根据视口数据判断键盘状态（单测用） */
export function computeKeyboard(p: { innerH: number; vvH: number; vvTop: number; baseline: number; focused: boolean; coarse: boolean; native: boolean }) {
  const overlay = Math.max(0, Math.round(p.innerH - p.vvH - p.vvTop));
  const shrunk = p.baseline - p.innerH;
  const isOpen = p.native || overlay > 120 || (p.coarse && p.focused && shrunk > 120);
  return { open: isOpen, kb: isOpen && overlay > 120 ? overlay : 0 };
}

function apply() {
  const vv = window.visualViewport;
  const innerH = window.innerHeight;
  if (!open && innerH > baseline) baseline = innerH;
  const r = computeKeyboard({
    innerH,
    vvH: vv?.height ?? innerH,
    vvTop: vv?.offsetTop ?? 0,
    baseline,
    focused: editableFocused(),
    coarse: window.matchMedia('(pointer: coarse)').matches,
    native: nativeOpen,
  });
  const root = document.documentElement;
  root.style.setProperty('--kb', `${r.kb}px`);
  if (r.open !== open) {
    open = r.open;
    root.classList.toggle('kb-open', open);
    for (const l of listeners) l(open);
  }
}

let started = false;
export function startKeyboardWatcher() {
  if (started) return;
  started = true;
  baseline = window.innerHeight;
  window.visualViewport?.addEventListener('resize', apply);
  window.visualViewport?.addEventListener('scroll', apply);
  window.addEventListener('resize', apply);
  window.addEventListener('orientationchange', () => {
    baseline = 0;
    setTimeout(apply, 300);
  });
  document.addEventListener('focusin', () => setTimeout(apply, 60));
  document.addEventListener('focusout', () => setTimeout(apply, 120));
  if (Capacitor.isNativePlatform()) {
    void import('@capacitor/keyboard').then(({ Keyboard }) => {
      void Keyboard.addListener('keyboardWillShow', () => {
        nativeOpen = true;
        apply();
      });
      void Keyboard.addListener('keyboardDidShow', () => {
        apply();
        document.querySelectorAll('.msg-list').forEach((el) => (el.scrollTop = el.scrollHeight));
      });
      void Keyboard.addListener('keyboardWillHide', () => {
        nativeOpen = false;
        apply();
      });
      void Keyboard.addListener('keyboardDidHide', apply);
    });
  }
  apply();
}
