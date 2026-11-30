import { statusLine } from '../lib/status';
import { APP_VERSION } from '../version';
import { motion } from 'framer-motion';
import { useChat } from '../store/chat';
import { useSettings } from '../store/settings';
import { useUI } from '../store/ui';
import { usePlayer } from '../music/player';
import { Avatar, Tap, listItem, listStagger } from '../components/ui';
import { IChevron, IGallery, IHeart, IHome, IMusic, IUser, IStar, IFeather, IMoon, IList, ISpark } from '../components/Icons';
import { Wave } from '../components/Wave';
import { daysBetween } from '../lib/format';
import { DEFAULT_CHARACTER_ID } from '../engine/prompt';

/** 主界面快捷入口（参考 93175 右图）：纪念日卡 + Now Playing + 菜单 */
export function HomeMenu({ onNavigate }: { onNavigate?: () => void }) {
  const s = useSettings();
  const chars = useChat((st) => st.characters);
  const p = usePlayer();
  const t = p.current();
  const partner = chars[DEFAULT_CHARACTER_ID] ?? Object.values(chars)[0];
  const days = s.anniversary ? daysBetween(s.anniversary, Date.now()) + 1 : 0;
  const ui = useUI.getState();
  const go = (fn: () => void) => {
    onNavigate?.();
    setTimeout(fn, onNavigate ? 180 : 0);
  };
  const items: { en: string; cn: string; icon: React.ReactNode; act: () => void }[] = [
    { en: 'Music', cn: '音乐', icon: <IMusic />, act: () => ui.push('music') },
    { en: 'Memory', cn: '记忆', icon: <IGallery />, act: () => ui.push('memory', { characterId: partner?.id }) },
    { en: 'Room', cn: '房间', icon: <IHome />, act: () => useUI.setState({ stack: [], tab: 'home' }) },
    { en: 'Myself', cn: '我', icon: <IUser />, act: () => ui.push('profile') },
    { en: 'Saved', cn: '收藏', icon: <IStar />, act: () => ui.push('saved') },
    { en: 'Invite', cn: '邀请 AI', icon: <ISpark />, act: () => ui.push('invite-agent') },
    { en: 'Glass', cn: '玻璃工坊', icon: <IFeather />, act: () => ui.push('glass-studio') },
    { en: 'Sense', cn: '感知', icon: <IMoon />, act: () => ui.push('settings-chat') },
    { en: 'Plugins', cn: '插件', icon: <ISpark />, act: () => ui.push('network') },
    { en: 'Develop', cn: '模型', icon: <IStar />, act: () => ui.push('settings-model') },
    { en: 'Themes', cn: '主题', icon: <IFeather />, act: () => ui.push('settings-appearance') },
    { en: 'Works', cn: '备份', icon: <IList />, act: () => ui.push('backup') },
  ];
  return (
    <motion.div variants={listStagger} initial="hidden" animate="show">
      <motion.div variants={listItem} className="card anni">
        <div className="cap">和{partner?.name ?? 'TA'}在一起</div>
        <div className="script">Anniversary</div>
        <div className="pair">
          <Avatar src={s.userAvatar} size={58} ring />
          <div className="ln">
            <IHeart />
          </div>
          <Avatar src={partner?.avatar} size={58} ring />
        </div>
        <div className="names">
          <span>{s.userName}</span>
          <span>{partner?.name}</span>
        </div>
        <Tap
          scale={0.96}
          onClick={() => go(() => ui.push('profile'))}
          style={{ display: 'block', margin: '6px auto 0' }}
        >
          <div className="days">
            {days > 0 ? days : '—'}
            <small>DAYS</small>
          </div>
        </Tap>
        <div className="muted serif" style={{ fontStyle: 'italic', letterSpacing: 2, marginTop: 4 }}>
          ✧ {s.moodLine || 'Grey mood'} ✧
        </div>
        {statusLine(s.userStatus) && <div className="me-status">{statusLine(s.userStatus)}</div>}
      </motion.div>
      <motion.button variants={listItem} className="card wave-np" style={{ width: '100%', marginTop: 12, textAlign: 'left' }} onClick={() => go(() => ui.push('music'))} whileTap={{ scale: 0.98 }}>
        <div className="tx">
          <div className="k">NOW PLAYING</div>
          <b>{t ? t.title : '还没有在听的歌'}</b>
          <div className="bar" style={{ marginTop: 8 }}>
            <i style={{ width: t && p.duration ? `${(p.position / p.duration) * 100}%` : '0%' }} />
          </div>
        </div>
        <Wave playing={p.playing} width={96} height={34} />
      </motion.button>
      <motion.div variants={listItem} className="card home-menu" style={{ marginTop: 12 }}>
        {items.map((it) => (
          <motion.button key={it.en} whileTap={{ scale: 0.98, backgroundColor: 'rgba(127,127,127,0.06)' }} onClick={() => go(it.act)}>
            <span className="ic">{it.icon}</span>
            <span>
              <span className="en">{it.en}</span>
              <span className="cn">{it.cn}</span>
            </span>
            <IChevron className="chev" />
          </motion.button>
        ))}
      </motion.div>
    </motion.div>
  );
}

export function MePage() {
  return (
    <div className="page with-tabbar">
      <div className="page-header">
        <h1>
          Myself<small>我</small>
        </h1>
      </div>
      <div className="page-body">
        <HomeMenu />
        <div className="small muted" style={{ textAlign: 'center', marginTop: 18, letterSpacing: 2 }}>
          MUSE CHAT · v{APP_VERSION}
        </div>
      </div>
    </div>
  );
}
