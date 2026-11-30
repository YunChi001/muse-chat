/**
 * 媒体气泡（v1.3）：图片宫格 / 视频 / 语音 / 文件 + 全屏看图（双指缩放、保存）。
 */
import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import type { Attachment, Message } from '../types';
import { fileIcon, openAttachment, saveAttachment, useMediaUrl } from '../lib/media';
import { formatBytes, formatSec } from '../engine/mediaText';
import { toast, useUI } from '../store/ui';

/* ---------------- 看图器 ---------------- */

interface ViewerState {
  items: Attachment[];
  index: number;
  open: (items: Attachment[], index: number) => void;
  close: () => void;
}
export const useViewer = create<ViewerState>((set) => ({
  items: [],
  index: 0,
  open: (items, index) => {
    const id = useUI.getState().pushOverlay(() => set({ items: [] }));
    set({ items, index });
    (useViewer as any)._overlay = id;
  },
  close: () => {
    const id = (useViewer as any)._overlay;
    if (id) useUI.getState().removeOverlay(id);
    set({ items: [] });
  },
}));

export function ImageViewer() {
  const { items, index, close } = useViewer();
  const [i, setI] = useState(index);
  const [tf, setTf] = useState({ s: 1, x: 0, y: 0 });
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const start = useRef<{ d: number; s: number; x: number; y: number; cx: number; cy: number } | null>(null);
  const lastTap = useRef(0);
  useEffect(() => {
    setI(index);
    setTf({ s: 1, x: 0, y: 0 });
  }, [index, items]);
  const cur = items[i];
  const url = useMediaUrl(cur, !!cur);
  if (!items.length || !cur) return <AnimatePresence />;

  const onDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = [...pts.current.values()];
    if (p.length === 2) start.current = { d: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y), s: tf.s, x: tf.x, y: tf.y, cx: (p[0].x + p[1].x) / 2, cy: (p[0].y + p[1].y) / 2 };
    else start.current = { d: 0, s: tf.s, x: tf.x, y: tf.y, cx: e.clientX, cy: e.clientY };
  };
  const onMove = (e: React.PointerEvent) => {
    if (!pts.current.has(e.pointerId) || !start.current) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = [...pts.current.values()];
    const st = start.current;
    if (p.length >= 2 && st.d) {
      const d = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
      const cx = (p[0].x + p[1].x) / 2, cy = (p[0].y + p[1].y) / 2;
      setTf({ s: Math.min(6, Math.max(1, (st.s * d) / st.d)), x: st.x + cx - st.cx, y: st.y + cy - st.cy });
    } else if (p.length === 1 && tf.s > 1) {
      setTf((t) => ({ ...t, x: st.x + e.clientX - st.cx, y: st.y + e.clientY - st.cy }));
    }
  };
  const onUp = (e: React.PointerEvent) => {
    const st = start.current;
    pts.current.delete(e.pointerId);
    if (pts.current.size === 0) {
      start.current = null;
      if (tf.s <= 1.02) {
        const dx = e.clientX - (st?.cx ?? e.clientX);
        if (Math.abs(dx) > 60 && items.length > 1) {
          setI((k) => Math.min(items.length - 1, Math.max(0, k + (dx < 0 ? 1 : -1))));
          setTf({ s: 1, x: 0, y: 0 });
        } else setTf({ s: 1, x: 0, y: 0 });
      }
      const now = Date.now();
      if (now - lastTap.current < 280) setTf((t) => (t.s > 1 ? { s: 1, x: 0, y: 0 } : { s: 2.4, x: 0, y: 0 }));
      lastTap.current = now;
    } else if (pts.current.size === 1) {
      const [p] = [...pts.current.values()];
      start.current = { d: 0, s: tf.s, x: tf.x, y: tf.y, cx: p.x, cy: p.y };
    }
  };

  return (
    <AnimatePresence>
      <motion.div key="viewer" className="viewer" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
        <div className="viewer-stage" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
          {cur.kind === 'video' ? (
            url && <video src={url} controls autoPlay playsInline className="viewer-media" />
          ) : (
            <motion.img
              key={cur.id}
              className="viewer-media"
              src={url ?? cur.thumb}
              alt={cur.name}
              draggable={false}
              initial={{ scale: 0.92, opacity: 0 }}
              animate={{ scale: tf.s, x: tf.x, y: tf.y, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 520, damping: 42, mass: 0.6 }}
            />
          )}
        </div>
        <div className="viewer-bar">
          <button onClick={close}>关闭</button>
          {items.length > 1 && (
            <span>
              {i + 1} / {items.length}
            </span>
          )}
          <button
            onClick={async () => {
              try {
                toast(await saveAttachment(cur), 'success');
              } catch (e) {
                toast((e as Error).message, 'error');
              }
            }}
          >
            保存
          </button>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}

/* ---------------- 气泡 ---------------- */

function Thumb({ a, onOpen, single }: { a: Attachment; onOpen: () => void; single: boolean }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [vis, setVis] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // 懒加载：进入视口才读原图（缩略图先顶上）
    const io = new IntersectionObserver((es) => es.some((x) => x.isIntersecting) && (setVis(true), io.disconnect()), { rootMargin: '200px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const gif = /gif/.test(a.mime);
  const url = useMediaUrl(a, vis && (gif || single) && a.kind === 'image');
  const ratio = a.width && a.height ? Math.min(1.6, Math.max(0.55, a.width / a.height)) : 1;
  return (
    <button ref={ref} className={`m-thumb ${a.kind}`} style={single ? { aspectRatio: String(ratio) } : undefined} onClick={onOpen}>
      {a.thumb || url ? <img src={(gif || single) && url ? url : a.thumb ?? url ?? ''} alt={a.name} loading="lazy" decoding="async" /> : <span className="m-ph">{a.kind === 'video' ? '▶' : '🖼'}</span>}
      {a.kind === 'video' && (
        <span className="m-play">
          <i />
          {a.duration ? <em>{formatSec(a.duration)}</em> : null}
        </span>
      )}
      {gif && <span className="m-gif">GIF</span>}
    </button>
  );
}

export function MediaGrid({ msg }: { msg: Message }) {
  const atts = (msg.attachments ?? []).filter((a) => a.kind === 'image' || a.kind === 'video');
  const open = (i: number) => useViewer.getState().open(atts, i);
  const n = atts.length;
  return (
    <div className={`media-bubble m-grid n${Math.min(n, 9)}`}>
      {atts.slice(0, 9).map((a, i) => (
        <Thumb key={a.id} a={a} single={n === 1} onOpen={() => open(i)} />
      ))}
      {msg.content && !atts.some((a) => a.name === msg.content) && <p className="m-cap">{msg.content}</p>}
    </div>
  );
}

const SPEEDS = [1, 1.5, 2];
let playingAudio: HTMLAudioElement | null = null;

export function VoiceBubble({ a, me }: { a: Attachment; me: boolean }) {
  const url = useMediaUrl(a);
  const [playing, setPlaying] = useState(false);
  const [prog, setProg] = useState(0);
  const [speed, setSpeed] = useState(1);
  const audio = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => audio.current?.pause(), []);
  const toggle = () => {
    if (!url) return;
    if (!audio.current) {
      const el = new Audio(url);
      el.ontimeupdate = () => setProg(el.duration ? el.currentTime / el.duration : 0);
      el.onended = () => {
        setPlaying(false);
        setProg(0);
      };
      el.onpause = () => setPlaying(false);
      el.onplay = () => setPlaying(true);
      audio.current = el;
    }
    const el = audio.current;
    el.playbackRate = speed;
    if (el.paused) {
      if (playingAudio && playingAudio !== el) playingAudio.pause();
      playingAudio = el;
      void el.play().catch(() => toast('无法播放这段语音', 'error'));
    } else el.pause();
  };
  const wf = a.waveform?.length ? a.waveform : new Array(32).fill(0.3);
  const width = Math.min(220, 96 + (a.duration ?? 1) * 6);
  return (
    <div className={`voice-bubble bubble ${me ? 'me' : 'ai'} ${playing ? 'playing' : ''}`} style={{ width }}>
      <button className="vb-play" onClick={toggle} aria-label={playing ? '暂停' : '播放语音'}>
        {playing ? '❚❚' : '▶'}
      </button>
      <span className="vb-wave" onClick={toggle}>
        {wf.slice(0, Math.max(12, Math.round(width / 6))).map((v, i, arr) => (
          <i key={i} style={{ height: `${Math.round(v * 100)}%`, opacity: i / arr.length <= prog ? 1 : 0.45 }} />
        ))}
      </span>
      <span className="vb-dur">{formatSec(a.duration)}</span>
      <button
        className="vb-speed"
        onClick={() => {
          const s = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
          setSpeed(s);
          if (audio.current) audio.current.playbackRate = s;
        }}
      >
        {speed}×
      </button>
      {a.transcript && <span className="vb-text">{a.transcript}</span>}
    </div>
  );
}

export function FileBubble({ a, me }: { a: Attachment; me: boolean }) {
  const ic = fileIcon(a.name);
  return (
    <button
      className={`file-bubble media-bubble ${me ? 'me' : 'ai'}`}
      onClick={async () => {
        try {
          if (a.url && !a.mediaId) window.open(a.url, '_blank');
          else await openAttachment(a);
        } catch (e) {
          toast((e as Error).message, 'error');
        }
      }}
    >
      <span className="fb-ic" style={{ background: ic.color }}>
        {ic.label}
      </span>
      <span className="fb-meta">
        <b>{a.name}</b>
        <small>{a.size ? formatBytes(a.size) : a.url ? '链接' : ''}</small>
      </span>
    </button>
  );
}

export function AudioFileBubble({ a, me }: { a: Attachment; me: boolean }) {
  const url = useMediaUrl(a);
  return (
    <div className={`file-bubble media-bubble ${me ? 'me' : 'ai'}`} style={{ flexDirection: 'column', alignItems: 'stretch' }}>
      <FileBubble a={a} me={me} />
      {url && <audio src={url} controls preload="none" style={{ width: 230, height: 36 }} />}
    </div>
  );
}
