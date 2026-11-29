import { create } from 'zustand';
import { db, kvGet, kvSet } from '../db';
import { useSettings } from '../store/settings';
import type { Track } from '../types';
import { uid } from '../lib/util';
import { parseLrc, currentLineIndex, type LrcLine } from './lrc';
import { readId3, guessFromFilename } from './id3';

export type PlayMode = 'loop' | 'one' | 'shuffle';

interface PlayerStore {
  tracks: Track[];
  currentId: string | null;
  playing: boolean;
  position: number;
  duration: number;
  mode: PlayMode;
  error: string;
  lyrics: LrcLine[];
  /** 每次切歌 +1，用于“一起听”检测换歌 */
  changeSeq: number;
  /** 一起听累计秒数 */
  listenedSec: number;
  toggleLike: (trackId: string) => Promise<void>;

  load: () => Promise<void>;
  importFiles: (files: File[]) => Promise<number>;
  addUrl: (url: string, title: string, artist: string) => Promise<void>;
  attachLrc: (trackId: string, lrc: string) => Promise<void>;
  setCover: (trackId: string, cover: string) => Promise<void>;
  remove: (trackId: string) => Promise<void>;
  play: (trackId?: string) => Promise<void>;
  pause: () => void;
  toggle: () => void;
  next: (auto?: boolean) => void;
  prev: () => void;
  seek: (t: number) => void;
  setMode: (m: PlayMode) => void;
  current: () => Track | undefined;
  currentLyric: () => string;
}

let audio: HTMLAudioElement | null = null;
let objectUrl: string | null = null;

function getAudio(): HTMLAudioElement {
  if (audio) return audio;
  audio = new Audio();
  audio.preload = 'metadata';
  let lastT = 0;
  let lastSave = 0;
  audio.addEventListener('timeupdate', () => {
    const cur = audio!.currentTime;
    const st = usePlayer.getState();
    const d = cur - lastT;
    lastT = cur;
    if (d > 0 && d < 2 && useSettings.getState().listenTogether) {
      const listenedSec = st.listenedSec + d;
      usePlayer.setState({ position: cur, listenedSec });
      if (Date.now() - lastSave > 10000) {
        lastSave = Date.now();
        void kvSet('listenedSec', listenedSec);
      }
    } else usePlayer.setState({ position: cur });
  });
  audio.addEventListener('durationchange', () => {
    const d = audio!.duration;
    if (isFinite(d)) {
      usePlayer.setState({ duration: d });
      const id = usePlayer.getState().currentId;
      if (id) void db.tracks.update(id, { duration: d });
    }
  });
  audio.addEventListener('play', () => usePlayer.setState({ playing: true, error: '' }));
  audio.addEventListener('pause', () => usePlayer.setState({ playing: false }));
  audio.addEventListener('ended', () => usePlayer.getState().next(true));
  audio.addEventListener('error', () => {
    if (!audio?.src) return;
    usePlayer.setState({ playing: false, error: '这首歌无法播放（链接失效或格式不支持）' });
  });
  return audio;
}

function srcOf(t: Track): string {
  if (objectUrl) {
    URL.revokeObjectURL(objectUrl);
    objectUrl = null;
  }
  if (t.source === 'local' && t.blob) {
    objectUrl = URL.createObjectURL(t.blob);
    return objectUrl;
  }
  return t.url ?? '';
}

function updateMediaSession(t: Track) {
  if (!('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: t.title,
      artist: t.artist,
      artwork: t.cover ? [{ src: t.cover, sizes: '512x512' }] : [],
    });
    navigator.mediaSession.setActionHandler('play', () => usePlayer.getState().toggle());
    navigator.mediaSession.setActionHandler('pause', () => usePlayer.getState().pause());
    navigator.mediaSession.setActionHandler('nexttrack', () => usePlayer.getState().next());
    navigator.mediaSession.setActionHandler('previoustrack', () => usePlayer.getState().prev());
  } catch {
    /* 部分 WebView 不支持 */
  }
}

export const usePlayer = create<PlayerStore>((set, get) => ({
  tracks: [],
  currentId: null,
  playing: false,
  position: 0,
  duration: 0,
  mode: 'loop',
  error: '',
  lyrics: [],
  changeSeq: 0,
  listenedSec: 0,

  load: async () => {
    const tracks = await db.tracks.orderBy('addedAt').toArray();
    const listenedSec = await kvGet<number>('listenedSec', 0);
    set({ tracks, listenedSec });
  },

  toggleLike: async (trackId) => {
    const t = get().tracks.find((x) => x.id === trackId);
    if (!t) return;
    await db.tracks.update(trackId, { liked: !t.liked });
    await get().load();
  },

  importFiles: async (files) => {
    let n = 0;
    const lrcFiles = files.filter((f) => /\.lrc$/i.test(f.name));
    for (const f of files) {
      if (!(f.type.startsWith('audio/') || /\.(mp3|m4a|aac|flac|wav|ogg|opus)$/i.test(f.name))) continue;
      const tag = await readId3(f);
      const guess = guessFromFilename(f.name);
      const base = f.name.replace(/\.[^.]+$/, '');
      const lrcFile = lrcFiles.find((l) => l.name.replace(/\.lrc$/i, '') === base);
      const lrc = lrcFile ? await lrcFile.text() : undefined;
      const t: Track = {
        id: uid('tr_'),
        title: tag.title || guess.title,
        artist: tag.artist || guess.artist,
        source: 'local',
        blob: f,
        cover: tag.cover,
        lrc,
        addedAt: Date.now() + n,
      };
      await db.tracks.put(t);
      n++;
    }
    await get().load();
    return n;
  },

  addUrl: async (url, title, artist) => {
    const t: Track = { id: uid('tr_'), title: title || '网络歌曲', artist: artist || '未知歌手', source: 'url', url, addedAt: Date.now() };
    await db.tracks.put(t);
    await get().load();
  },

  attachLrc: async (trackId, lrc) => {
    await db.tracks.update(trackId, { lrc });
    await get().load();
    if (get().currentId === trackId) set({ lyrics: parseLrc(lrc) });
  },

  setCover: async (trackId, cover) => {
    await db.tracks.update(trackId, { cover });
    await get().load();
  },

  remove: async (trackId) => {
    if (get().currentId === trackId) {
      getAudio().pause();
      getAudio().removeAttribute('src');
      set({ currentId: null, playing: false, position: 0, duration: 0, lyrics: [] });
    }
    await db.tracks.delete(trackId);
    await get().load();
  },

  play: async (trackId) => {
    const a = getAudio();
    const id = trackId ?? get().currentId ?? get().tracks[0]?.id;
    if (!id) return;
    const t = get().tracks.find((x) => x.id === id);
    if (!t) return;
    if (id !== get().currentId || !a.src) {
      a.src = srcOf(t);
      set({ currentId: id, position: 0, duration: t.duration ?? 0, lyrics: t.lrc ? parseLrc(t.lrc) : [], changeSeq: get().changeSeq + 1, error: '' });
      updateMediaSession(t);
    }
    try {
      await a.play();
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') set({ error: '播放失败：' + ((e as Error)?.message ?? '未知错误'), playing: false });
    }
  },

  pause: () => getAudio().pause(),
  toggle: () => {
    const a = getAudio();
    if (get().playing) a.pause();
    else void get().play();
  },

  next: (auto) => {
    const { tracks, currentId, mode } = get();
    if (!tracks.length) return;
    if (auto && mode === 'one') {
      getAudio().currentTime = 0;
      void getAudio().play();
      return;
    }
    const i = tracks.findIndex((t) => t.id === currentId);
    let n = (i + 1) % tracks.length;
    if (mode === 'shuffle' && tracks.length > 1) {
      do n = Math.floor(Math.random() * tracks.length);
      while (n === i);
    }
    void get().play(tracks[n].id);
  },

  prev: () => {
    const { tracks, currentId } = get();
    if (!tracks.length) return;
    if (getAudio().currentTime > 4) {
      getAudio().currentTime = 0;
      return;
    }
    const i = tracks.findIndex((t) => t.id === currentId);
    void get().play(tracks[(i - 1 + tracks.length) % tracks.length].id);
  },

  seek: (t) => {
    const a = getAudio();
    if (isFinite(t)) a.currentTime = t;
    set({ position: t });
  },

  setMode: (mode) => set({ mode }),
  current: () => get().tracks.find((t) => t.id === get().currentId),
  currentLyric: () => {
    const { lyrics, position } = get();
    const i = currentLineIndex(lyrics, position);
    return i >= 0 ? lyrics[i].text : '';
  },
}));
