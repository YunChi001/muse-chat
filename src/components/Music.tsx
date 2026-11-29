import { motion } from 'framer-motion';
import { usePlayer } from '../music/player';
import type { MusicInfo } from '../types';
import { formatDuration } from '../lib/util';
import { IHeadphone, IHeart, IMusic } from './Icons';
import { useUI } from '../store/ui';

export function Disc({ cover, size = 56, spinning }: { cover?: string; size?: number; spinning?: boolean }) {
  return (
    <div className={`disc ${spinning ? 'on' : ''}`} style={{ width: size, height: size }}>
      <div className="label">{cover ? <img src={cover} alt="" /> : null}</div>
    </div>
  );
}

/** 置顶“一起听”卡片（参考 93181）：黑胶 + 歌名 + 歌手 ♡ ⌂ + 进度 + 当前歌词 */
export function NowPlayingCard() {
  const p = usePlayer();
  const t = p.current();
  if (!t) return null;
  const pct = p.duration ? (p.position / p.duration) * 100 : 0;
  return (
    <motion.button
      className="np-card"
      initial={{ opacity: 0, y: -14, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -12, scale: 0.96 }}
      transition={{ type: 'spring', stiffness: 380, damping: 32 }}
      whileTap={{ scale: 0.98 }}
      onClick={() => useUI.getState().push('music')}
    >
      <Disc cover={t.cover} size={58} spinning={p.playing} />
      <div className="info">
        <div className="l1">
          <span className="t">{t.title}</span>
          <span className="a">
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.artist}</span>
            <IHeart style={{ color: 'var(--like)' }} />
            <IHeadphone />
          </span>
        </div>
        <div className="bar">
          <i style={{ width: `${pct}%` }} />
        </div>
        <div className="ly">{p.currentLyric() || (p.playing ? '♪ ~' : '已暂停')}</div>
      </div>
    </motion.button>
  );
}

/** 聊天消息中的音乐卡片 */
export function MusicCard({ music }: { music: MusicInfo }) {
  const p = usePlayer();
  const isCur = !!music.trackId && p.currentId === music.trackId;
  const pct = isCur && p.duration ? (p.position / p.duration) * 100 : 0;
  return (
    <motion.button
      className="music-card"
      whileTap={{ scale: 0.97 }}
      onClick={() => {
        if (music.trackId && p.tracks.some((t) => t.id === music.trackId)) {
          if (isCur) p.toggle();
          else void p.play(music.trackId);
        } else useUI.getState().push('music');
      }}
    >
      <div className="label">♪ LISTEN TOGETHER · 一起听</div>
      <div className="top">
        {music.cover ? <Disc cover={music.cover} size={48} spinning={isCur && p.playing} /> : <Disc size={48} spinning={isCur && p.playing} />}
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="t">{music.title}</div>
          <div className="a">{music.artist}</div>
        </div>
        {!music.cover && <IMusic style={{ width: 18, height: 18, color: 'var(--muted)' }} />}
      </div>
      <div className="bar">
        <i style={{ width: `${pct}%` }} />
      </div>
      <div className="times">
        <span>{isCur ? formatDuration(p.position) : '0:00'}</span>
        <span>{isCur ? formatDuration(p.duration) : '--:--'}</span>
      </div>
    </motion.button>
  );
}
