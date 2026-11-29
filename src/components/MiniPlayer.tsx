import { motion, useMotionValue, animate } from 'framer-motion';
import { useEffect, useRef } from 'react';
import { usePlayer } from '../music/player';
import { useUI } from '../store/ui';
import { useSettings } from '../store/settings';
import { Disc } from './Music';
import { IPause, IPlay } from './Icons';

/** 可拖动的迷你播放器，松手后吸附到最近的左右边缘 */
export function MiniPlayer() {
  const p = usePlayer();
  const t = p.current();
  const stack = useUI((s) => s.stack);
  const listen = useSettings((s) => s.listenTogether);
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const ref = useRef<HTMLDivElement>(null);
  const moved = useRef(false);

  useEffect(() => {
    x.set(window.innerWidth - 230);
    y.set(window.innerHeight - 190);
  }, []);

  const top = stack[stack.length - 1];
  if (!t || (top?.name === 'chat' && listen)) return null;

  const snap = () => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth;
    const H = window.innerHeight;
    const nx = x.get() + w / 2 < window.innerWidth / 2 ? 10 : window.innerWidth - w - 10;
    const ny = Math.min(Math.max(y.get(), 60), H - 150);
    animate(x, nx, { type: 'spring', stiffness: 420, damping: 32 });
    animate(y, ny, { type: 'spring', stiffness: 420, damping: 32 });
  };

  return (
    <motion.div
      ref={ref}
      className="mini-player"
      style={{ x, y, left: 0, top: 0 }}
      drag
      dragMomentum={false}
      onDragStart={() => (moved.current = true)}
      onDragEnd={() => {
        snap();
        setTimeout(() => (moved.current = false), 50);
      }}
      initial={{ opacity: 0, scale: 0.8 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ type: 'spring', stiffness: 400, damping: 28 }}
      onClick={() => !moved.current && useUI.getState().push('music')}
    >
      <Disc cover={t.cover} size={40} spinning={p.playing} />
      <div className="mt">
        <b>{t.title}</b>
        <span>{t.artist}</span>
      </div>
      <motion.button
        className="pp"
        whileTap={{ scale: 0.85 }}
        onClick={(e) => {
          e.stopPropagation();
          p.toggle();
        }}
      >
        {p.playing ? <IPause /> : <IPlay />}
      </motion.button>
    </motion.div>
  );
}
