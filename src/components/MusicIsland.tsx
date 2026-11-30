import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { usePlayer } from '../music/player';
import { useUI } from '../store/ui';
import { IPause, IPlay, INext } from './Icons';

/** 五根跳动的音柱（暂停时平躺） */
function Bars({ on, size = 'sm' }: { on: boolean; size?: 'sm' | 'md' }) {
  return (
    <span className={`isl-bars ${size} ${on ? 'on' : ''}`} aria-hidden>
      <i />
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}

const spring = { type: 'spring' as const, stiffness: 520, damping: 38, mass: 0.9 };

/**
 * 灵动岛式音乐胶囊（参考 93198 “听歌会上胶囊”）。
 * 放歌时贴着状态栏居中出现一枚黑色胶囊：左边旋转的小封面，右边跳动的音柱；
 * 点一下像 iOS 灵动岛一样弹性展开成控制卡（歌名 / 歌手 / 播放暂停 / 下一首 / 进度），5 秒无操作自动收起；
 * 切歌时自动展开 2.4 秒报幕。
 */
export function MusicIsland({ hidden }: { hidden?: boolean }) {
  const p = usePlayer();
  const t = p.current();
  const [expanded, setExpanded] = useState(false);
  const [linger, setLinger] = useState(false);
  const idle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(p.changeSeq);

  const arm = (ms = 5000) => {
    if (idle.current) clearTimeout(idle.current);
    idle.current = setTimeout(() => setExpanded(false), ms);
  };

  // 切歌报幕
  useEffect(() => {
    if (p.changeSeq !== seq.current) {
      seq.current = p.changeSeq;
      if (p.playing) {
        setExpanded(true);
        arm(2400);
      }
    }
  }, [p.changeSeq, p.playing]);

  // 暂停后保留几秒，方便再点播放
  useEffect(() => {
    if (p.playing) {
      setLinger(true);
      return;
    }
    const tm = setTimeout(() => setLinger(false), 6000);
    return () => clearTimeout(tm);
  }, [p.playing]);

  useEffect(() => () => void (idle.current && clearTimeout(idle.current)), []);

  const visible = !!t && !hidden && (p.playing || linger || expanded);
  const pct = p.duration ? Math.min(100, (p.position / p.duration) * 100) : 0;

  return (
    <AnimatePresence>
      {visible && t && (
        <motion.div
          key="island"
          className={`music-island ${expanded ? 'open' : ''}`}
          layout
          initial={{ opacity: 0, scale: 0.6, y: -6 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.6, y: -6, transition: { duration: 0.22 } }}
          transition={{ ...spring, layout: spring }}
          style={{ borderRadius: expanded ? 30 : 18 }}
          onClick={() => {
            if (!expanded) {
              setExpanded(true);
              arm();
            }
          }}
          role="button"
          aria-label={`正在播放 ${t.title}`}
        >
          {expanded ? (
            <motion.div className="isl-open" initial={{ opacity: 0, filter: 'blur(6px)' }} animate={{ opacity: 1, filter: 'blur(0px)' }} transition={{ duration: 0.28, delay: 0.06 }}>
              <div className="isl-row">
                <motion.button
                  layoutId="isl-cover"
                  className="isl-cover big"
                  onClick={(e) => {
                    e.stopPropagation();
                    setExpanded(false);
                    useUI.getState().push('music');
                  }}
                >
                  {t.cover ? <img src={t.cover} alt="" /> : <span>♪</span>}
                </motion.button>
                <div
                  className="isl-meta"
                  onClick={(e) => {
                    e.stopPropagation();
                    setExpanded(false);
                    useUI.getState().push('music');
                  }}
                >
                  <b>{t.title}</b>
                  <span>{t.artist}</span>
                </div>
                <Bars on={p.playing} size="md" />
              </div>
              <div className="isl-ctrl">
                <div className="isl-prog">
                  <i style={{ width: pct + '%' }} />
                </div>
                <motion.button
                  whileTap={{ scale: 0.8 }}
                  aria-label={p.playing ? '暂停' : '播放'}
                  onClick={(e) => {
                    e.stopPropagation();
                    p.toggle();
                    arm();
                  }}
                >
                  {p.playing ? <IPause /> : <IPlay />}
                </motion.button>
                <motion.button
                  whileTap={{ scale: 0.8 }}
                  aria-label="下一首"
                  onClick={(e) => {
                    e.stopPropagation();
                    p.next();
                    arm();
                  }}
                >
                  <INext />
                </motion.button>
              </div>
            </motion.div>
          ) : (
            <div className="isl-closed">
              <motion.span layoutId="isl-cover" className={`isl-cover ${p.playing ? 'spin' : ''}`}>
                {t.cover ? <img src={t.cover} alt="" /> : <span>♪</span>}
              </motion.span>
              <span className="isl-gap" />
              <Bars on={p.playing} />
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
