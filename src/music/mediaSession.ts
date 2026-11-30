/**
 * 系统媒体会话（v1.3）：替代 App 内的“灵动岛”胶囊。
 * Android：@capgo/capacitor-media-session → MediaSession + 前台服务 MediaStyle 通知，
 * ColorOS 会自动把它显示在 流体云 / 锁屏 / 通知栏，带封面、歌名、歌手、上一首/播放暂停/下一首。
 * 网页：navigator.mediaSession 作为回退。
 */
import { Capacitor } from '@capacitor/core';
import { usePlayer } from './player';

type Action = 'play' | 'pause' | 'nexttrack' | 'previoustrack' | 'seekto' | 'stop';

interface Bridge {
  setMetadata(m: { title?: string; artist?: string; album?: string; artwork?: { src: string; sizes?: string; type?: string }[] }): Promise<void>;
  setPlaybackState(s: { playbackState: 'none' | 'paused' | 'playing' }): Promise<void>;
  setPositionState(p: { duration?: number; position?: number; playbackRate?: number }): Promise<void>;
  setActionHandler(o: { action: Action }, h: ((d: { action: Action; seekTime?: number | null }) => void) | null): Promise<void>;
}

const webBridge = (): Bridge | null => {
  const ms = typeof navigator !== 'undefined' ? navigator.mediaSession : undefined;
  if (!ms) return null;
  return {
    async setMetadata(m) {
      ms.metadata = new MediaMetadata({ title: m.title, artist: m.artist, album: m.album, artwork: m.artwork });
    },
    async setPlaybackState(s) {
      ms.playbackState = s.playbackState;
    },
    async setPositionState(p) {
      try {
        if (p.duration && isFinite(p.duration)) ms.setPositionState({ duration: p.duration, position: Math.min(p.position ?? 0, p.duration), playbackRate: p.playbackRate ?? 1 });
      } catch {
        /* ignore */
      }
    },
    async setActionHandler(o, h) {
      try {
        ms.setActionHandler(o.action as MediaSessionAction, h ? (d) => h({ action: o.action, seekTime: d.seekTime }) : null);
      } catch {
        /* 不支持的动作 */
      }
    },
  };
};

let started = false;

export async function startMediaSession() {
  if (started) return;
  started = true;
  let bridge: Bridge | null = null;
  if (Capacitor.isNativePlatform()) {
    try {
      const mod = await import('@capgo/capacitor-media-session');
      bridge = mod.MediaSession as unknown as Bridge;
    } catch {
      bridge = null;
    }
  }
  bridge = bridge ?? webBridge();
  if (!bridge) return;
  const b = bridge;
  const p = () => usePlayer.getState();
  const handlers: [Action, (d: { seekTime?: number | null }) => void][] = [
    ['play', () => void p().play()],
    ['pause', () => p().pause()],
    ['nexttrack', () => p().next()],
    ['previoustrack', () => p().prev()],
    ['stop', () => p().pause()],
    ['seekto', (d) => d.seekTime != null && p().seek(d.seekTime)],
  ];
  for (const [a, h] of handlers) void b.setActionHandler({ action: a }, (d) => h(d)).catch(() => {});

  let lastId: string | null = null;
  let lastPlaying: boolean | null = null;
  let lastPosAt = 0;
  usePlayer.subscribe((st) => {
    const t = st.tracks.find((x) => x.id === st.currentId);
    if (!t) {
      if (lastPlaying !== null) void b.setPlaybackState({ playbackState: 'none' }).catch(() => {});
      lastId = null;
      lastPlaying = null;
      return;
    }
    if (t.id !== lastId) {
      lastId = t.id;
      const art = t.cover ? [{ src: t.cover, sizes: '512x512', type: t.cover.startsWith('data:image/png') ? 'image/png' : 'image/jpeg' }] : [{ src: new URL('icon.png', document.baseURI).href, sizes: '512x512', type: 'image/png' }];
      void b.setMetadata({ title: t.title, artist: t.artist, album: '星瞳 Muse', artwork: art }).catch(() => {});
    }
    if (st.playing !== lastPlaying) {
      lastPlaying = st.playing;
      void b.setPlaybackState({ playbackState: st.playing ? 'playing' : 'paused' }).catch(() => {});
      lastPosAt = 0;
    }
    // 进度：最多 5 秒同步一次（系统会自己外推）
    const now = Date.now();
    if (st.duration && now - lastPosAt > 5000) {
      lastPosAt = now;
      void b.setPositionState({ duration: st.duration, position: st.position, playbackRate: 1 }).catch(() => {});
    }
  });
}
