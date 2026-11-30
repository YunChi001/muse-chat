import React from 'react';
import ReactDOM from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { LocalNotifications } from '@capacitor/local-notifications';
import './index.css';
import './glass.css';
import './v13.css';
import App from './App';
import { seedIfEmpty } from './db';
import { useSettings } from './store/settings';
import { useChat } from './store/chat';
import { useUI } from './store/ui';
import { usePlayer } from './music/player';
import { applyTheme } from './themes/themes';
import { startListenTogetherWatcher, startProactiveLoop } from './engine/chatEngine';
import { startReminderLoop } from './lib/notify';
import { maybeAutoDiary } from './engine/autoDiary';
import { startKeyboardWatcher } from './lib/keyboard';
import { startMediaSession } from './music/mediaSession';
import { startAgents } from './engine/agents';
import { startScheduler } from './lib/scheduler';

async function boot() {
  await useSettings.getState().load();
  applyTheme(useSettings.getState().theme);
  await seedIfEmpty();
  await useChat.getState().loadAll();
  await usePlayer.getState().load();
  const q = new URLSearchParams(location.search);
  if (q.get('demo')) {
    const { seedDemo } = await import('./lib/demoSeed');
    await seedDemo(q.get('theme') ?? undefined);
    applyTheme(useSettings.getState().theme);
    if (q.get('media')) {
      const { seedMediaDemo } = await import('./lib/demoSeed');
      await seedMediaDemo().catch((e) => console.warn('media demo', e));
    }
    const open = q.get('open');
    if (open) useUI.setState(open === 'chat' ? { stack: [{ name: 'chat', params: { convId: 'c_muse' }, key: 'demo-chat' }] } : { stack: [{ name: open as any, params: { characterId: 'muse' }, key: 'demo-' + open }] });
    const tab = q.get('tab');
    if (tab) useUI.setState({ tab: tab as any });
    const thought = q.get('thought');
    if (thought === 'meta' || thought === 'pill') useSettings.getState().set({ thoughtStyle: thought });
    const glass = q.get('glass');
    if (glass) useSettings.getState().set({ glass: glass as any });
    // 仅演示模式：供截图/冒烟脚本驱动路由与设置
    (window as any).__museUI = useUI;
    (window as any).__museSettings = useSettings;
    (window as any).__museChat = useChat;
    (window as any).__musePlayer = usePlayer;
  }

  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );

  startKeyboardWatcher();
  void startMediaSession();
  startAgents();
  startScheduler();
  startProactiveLoop();
  startListenTogetherWatcher();
  startReminderLoop((id) => (id ? useChat.getState().characters[id]?.name ?? '' : ''));
  setTimeout(() => void maybeAutoDiary(), 8000);

  if (Capacitor.isNativePlatform()) {
    // Android 返回键：先关弹层，再退页面，最后最小化
    void CapApp.addListener('backButton', () => {
      if (!useUI.getState().back()) void CapApp.minimizeApp();
    });
    // 点击通知 → 打开对应会话
    void LocalNotifications.addListener('localNotificationActionPerformed', (a) => {
      const convId = a.notification.extra?.convId;
      if (convId) {
        useUI.setState({ tab: 'chats' });
        const wide = window.matchMedia('(min-width: 820px)').matches;
        if (wide) useUI.getState().open('chat', { convId });
        else useUI.setState({ stack: [{ name: 'chat', params: { convId }, key: 'chat-n' + Date.now() }] });
      }
    });
  } else {
    // 浏览器调试：Esc 当作返回键
    window.addEventListener('keydown', (e) => e.key === 'Escape' && useUI.getState().back());
  }
}

boot().catch((e) => {
  console.error(e);
  document.getElementById('root')!.innerHTML = `<div style="padding:40px;font-family:sans-serif;color:#c55">启动失败：${String(e?.message ?? e)}</div>`;
});
