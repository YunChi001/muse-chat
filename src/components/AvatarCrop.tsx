/**
 * 头像选择 + 裁剪（v1.3）：相册 / 相机 → 圆形取景框里拖动、双指缩放 → 输出 320×320。
 * GIF 动图头像：1.5MB 以内原样保留（不裁剪，保持会动）。
 */
import { AnimatePresence, motion } from 'framer-motion';
import { useRef, useState } from 'react';
import { create } from 'zustand';
import { fileToDataURL, pickFiles } from '../lib/util';
import { toast, useUI } from '../store/ui';

interface CropState {
  src: string | null;
  resolve: ((v: string | null) => void) | null;
}
const useCrop = create<CropState>(() => ({ src: null, resolve: null }));

export async function pickAvatar(source: 'gallery' | 'camera' = 'gallery'): Promise<string | null> {
  const [f] = await pickFiles('image/*', false, source === 'camera' ? 'user' : undefined);
  if (!f) return null;
  if (/gif/.test(f.type)) {
    if (f.size <= 1.5 * 1024 * 1024) return fileToDataURL(f);
    toast('GIF 超过 1.5MB，将裁成静态头像');
  }
  const src = await fileToDataURL(f);
  return new Promise((resolve) => {
    const id = useUI.getState().pushOverlay(() => {
      useCrop.setState({ src: null, resolve: null });
      resolve(null);
    });
    useCrop.setState({
      src,
      resolve: (v) => {
        useUI.getState().removeOverlay(id);
        resolve(v);
      },
    });
  });
}

const BOX = 260;

export function AvatarCropHost() {
  const { src, resolve } = useCrop();
  const img = useRef<HTMLImageElement>(null);
  const [tf, setTf] = useState({ s: 1, x: 0, y: 0 });
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const st = useRef<{ d: number; s: number; x: number; y: number; cx: number; cy: number } | null>(null);
  const [base, setBase] = useState(1);

  const close = (v: string | null) => {
    resolve?.(v);
    useCrop.setState({ src: null, resolve: null });
    setTf({ s: 1, x: 0, y: 0 });
  };

  const done = () => {
    const el = img.current;
    if (!el) return close(null);
    const out = 320;
    const c = document.createElement('canvas');
    c.width = out;
    c.height = out;
    const ctx = c.getContext('2d')!;
    const k = base * tf.s; // 原图像素 → 屏幕像素
    const sw = BOX / k, sh = BOX / k;
    const sx = el.naturalWidth / 2 - (BOX / 2 + tf.x) / k;
    const sy = el.naturalHeight / 2 - (BOX / 2 + tf.y) / k;
    ctx.drawImage(el, sx, sy, sw, sh, 0, 0, out, out);
    close(c.toDataURL('image/jpeg', 0.88));
  };

  const down = (e: React.PointerEvent) => {
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = [...pts.current.values()];
    st.current = p.length >= 2 ? { d: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y), s: tf.s, x: tf.x, y: tf.y, cx: 0, cy: 0 } : { d: 0, s: tf.s, x: tf.x, y: tf.y, cx: e.clientX, cy: e.clientY };
  };
  const move = (e: React.PointerEvent) => {
    if (!pts.current.has(e.pointerId) || !st.current) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = [...pts.current.values()];
    const s0 = st.current;
    if (p.length >= 2 && s0.d) setTf((t) => ({ ...t, s: Math.min(5, Math.max(1, (s0.s * Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y)) / s0.d)) }));
    else if (p.length === 1) setTf((t) => ({ ...t, x: s0.x + e.clientX - s0.cx, y: s0.y + e.clientY - s0.cy }));
  };
  const up = (e: React.PointerEvent) => {
    pts.current.delete(e.pointerId);
    const [p] = [...pts.current.values()];
    st.current = p ? { d: 0, s: tf.s, x: tf.x, y: tf.y, cx: p.x, cy: p.y } : null;
  };

  return (
    <AnimatePresence>
      {src && (
        <motion.div className="crop-root" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="crop-title">移动和缩放</div>
          <div className="crop-box" style={{ width: BOX, height: BOX }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onWheel={(e) => setTf((t) => ({ ...t, s: Math.min(5, Math.max(1, t.s - e.deltaY / 500)) }))}>
            <img
              ref={img}
              src={src}
              alt=""
              draggable={false}
              onLoad={(e) => {
                const el = e.currentTarget;
                setBase(BOX / Math.min(el.naturalWidth, el.naturalHeight));
              }}
              style={{ width: img.current ? img.current.naturalWidth * base : undefined, transform: `translate(-50%, -50%) translate(${tf.x}px, ${tf.y}px) scale(${tf.s})` }}
            />
            <div className="crop-mask" />
          </div>
          <input className="gs-range" type="range" min={1} max={5} step={0.01} value={tf.s} style={{ width: BOX, ['--p' as any]: `${((tf.s - 1) / 4) * 100}%` }} onChange={(e) => setTf((t) => ({ ...t, s: Number(e.target.value) }))} />
          <div className="crop-btns">
            <button onClick={() => close(null)}>取消</button>
            <button className="primary" onClick={done}>
              完成
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
