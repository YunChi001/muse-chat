import { AnimatePresence, motion, useDragControls } from 'framer-motion';
import { lazy, memo, Suspense, useEffect, useRef, useState } from 'react';
import { useUI, type Route, type Tab } from './store/ui';
import { useChat } from './store/chat';
import { resolveGlass, useSettings } from './store/settings';
import { usePlayer } from './music/player';
import { ChatList } from './pages/ChatList';
import { Contacts } from './pages/Contacts';
import { MePage } from './pages/Me';
import { ChatView } from './pages/ChatView';
import { MomentsPage } from './pages/Moments';
import { CharacterEdit } from './pages/CharacterEdit';
import { MemoryPage } from './pages/MemoryPage';
import { MusicPage } from './pages/MusicPage';
import { SettingsModel, SettingsChat, SettingsAppearance, ProfilePage, BackupPage, AboutPage, NetworkPage } from './pages/Settings';
import { GroupNew } from './pages/GroupNew';
import { GlassStudio } from './pages/GlassStudio';
import { InviteAgentPage } from './pages/InviteAgent';
import { SavedPage } from './pages/Saved';
import { ImageViewer } from './components/Media';
import { AvatarCropHost } from './components/AvatarCrop';
import { CallPage } from './pages/CallPage';
import { DialogHost, Toasts, Avatar } from './components/ui';
import { MiniPlayer } from './components/MiniPlayer';
import { applyTheme, setCustomBgDark } from './themes/themes';
import { bgSource, buildLumaMap, configureRefraction, configureRims, scheduleRims } from './glass/engine';
import { getTheme } from './themes/themes';
import { IChat, IUsers, IHome, IFeather, IUser } from './components/Icons';
import { useBanner } from './lib/notify';

const TABS: { id: Tab; label: string; icon: React.ReactNode }[] = [
  { id: 'chats', label: '消息', icon: <IChat /> },
  { id: 'contacts', label: '联系人', icon: <IUsers /> },
  { id: 'home', label: '小岛', icon: <IHome /> },
  { id: 'moments', label: '动态', icon: <IFeather /> },
  { id: 'me', label: '我', icon: <IUser /> },
];

/** 像素小岛按需加载（canvas 循环只在可见时运行） */
const IslandPage = lazy(() => import('./pages/Island').then((m) => ({ default: m.IslandPage })));
const IslandLazy = () => (
  <Suspense fallback={<div className="page" />}>
    <IslandPage />
  </Suspense>
);

function useWide() {
  const q = '(min-width: 820px)';
  const [wide, setWide] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setWide(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return wide;
}

const TabBar = memo(function TabBar() {
  const tab = useUI((s) => s.tab);
  const unread = useChat((s) => s.conversations.reduce((n, c) => n + c.unread, 0));
  return (
    <div className="tabbar">
      {TABS.map((t) => (
        <motion.button key={t.id} className={tab === t.id ? 'active' : ''} whileTap={{ scale: 0.88 }} onClick={() => useUI.getState().setTab(t.id)}>
          {tab === t.id && <motion.i layoutId="tab-pill" className="tab-pill" transition={{ type: 'spring', stiffness: 480, damping: 36 }} />}
          {t.icon}
          <span>{t.label}</span>
          {t.id === 'chats' && unread > 0 && (
            <motion.span className="dot" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 600, damping: 20 }}>
              {unread > 99 ? '99+' : unread}
            </motion.span>
          )}
        </motion.button>
      ))}
    </div>
  );
});

const TabRoot = memo(function TabRoot({ wide }: { wide: boolean }) {
  const tab = useUI((s) => s.tab);
  // 只订阅“双栏下选中的会话”这个原始值：手机上推入页面时底层列表不再整页重渲染
  const selected = useUI((s) => (wide && s.stack[0]?.name === 'chat' ? (s.stack[0].params?.convId as string | undefined) : undefined));
  const openChat = (id: string) => (wide ? useUI.getState().open('chat', { convId: id }) : useUI.getState().push('chat', { convId: id }));
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={tab}
        className="layer"
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -6 }}
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      >
        {tab === 'chats' && <ChatList selectedId={selected} onOpen={openChat} />}
        {tab === 'contacts' && <Contacts onChat={openChat} />}
        {tab === 'home' &&
          (wide ? (
            // 平板：小岛在右侧大画布里运行，左栏只放说明
            <div className="page">
              <div className="placeholder" style={{ position: 'absolute', inset: 0 }}>
                <span className="script">Island</span>
                <span style={{ letterSpacing: 3 }}>像素小岛 · 在右侧和 TA 一起玩</span>
              </div>
            </div>
          ) : (
            <IslandLazy />
          ))}
        {tab === 'moments' && <MomentsPage />}
        {tab === 'me' && <MePage />}
      </motion.div>
    </AnimatePresence>
  );
});

function RouteView({ route, wide }: { route: Route; wide: boolean }) {
  const p = route.params ?? {};
  switch (route.name) {
    case 'chat':
      return <ChatView convId={p.convId} wide={wide && useUI.getState().stack.length === 1} />;
    case 'character-edit':
      return <CharacterEdit id={p.id} />;
    case 'memory':
      return <MemoryPage characterId={p.characterId} />;
    case 'music':
      return <MusicPage />;
    case 'settings-model':
      return <SettingsModel />;
    case 'settings-chat':
      return <SettingsChat focus={p.focus} />;
    case 'settings-appearance':
      return <SettingsAppearance />;
    case 'backup':
      return <BackupPage />;
    case 'about':
      return <AboutPage />;
    case 'group-new':
      return <GroupNew />;
    case 'network':
      return <NetworkPage />;
    case 'call':
      return <CallPage convId={p.convId} characterId={p.characterId} />;
    case 'profile':
      return <ProfilePage />;
    case 'glass-studio':
      return <GlassStudio />;
    case 'invite-agent':
      return <InviteAgentPage />;
    case 'saved':
      return <SavedPage />;
    default:
      return null;
  }
}

/**
 * 堆叠页：从右侧滑入；左边缘右滑返回（iOS 式）。
 * v1.3 性能：只动 transform；下层页不再做 -22% 视差（视差会让下层所有玻璃层每帧重算模糊）；
 * will-change 只在动画进行中开启。
 */
function StackLayer({ route, wide, index }: { route: Route; wide: boolean; index: number; depth: number }) {
  const controls = useDragControls();
  const ref = useRef<HTMLDivElement>(null);
  const setWill = (on: boolean) => {
    if (ref.current) ref.current.style.willChange = on ? 'transform' : '';
    document.documentElement.classList.toggle('nav-anim', on);
    if (!on) scheduleRims(30);
  };
  return (
    <motion.div
      ref={ref}
      className="layer stacked"
      style={{ zIndex: 10 + index }}
      initial={wide && index === 0 ? { opacity: 0, x: 24 } : { x: '100%' }}
      animate={{ x: 0, opacity: 1 }}
      exit={wide && index === 0 ? { opacity: 0, x: 24 } : { x: '100%' }}
      transition={{ type: 'tween', duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      onAnimationStart={() => setWill(true)}
      onAnimationComplete={() => setWill(false)}
      drag={wide && index === 0 ? false : 'x'}
      dragListener={false}
      dragControls={controls}
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={{ left: 0, right: 1 }}
      onDragEnd={(_, info) => {
        if (info.offset.x > 110 || info.velocity.x > 700) useUI.getState().pop();
      }}
    >
      <div className="layer-bg" />
      <RouteView route={route} wide={wide} />
      {!(wide && index === 0) && <div className="edge-swipe" onPointerDown={(e) => controls.start(e)} />}
    </motion.div>
  );
}

function Banner() {
  const b = useBanner((s) => s.banner);
  return (
    <AnimatePresence>
      {b && (
        <motion.button
          key={b.id}
          className="banner"
          initial={{ y: -120, opacity: 0, scale: 0.96 }}
          animate={{ y: 0, opacity: 1, scale: 1 }}
          exit={{ y: -120, opacity: 0 }}
          transition={{ type: 'spring', stiffness: 420, damping: 34 }}
          drag="y"
          dragConstraints={{ top: 0, bottom: 0 }}
          onDragEnd={(_, i) => i.offset.y < -30 && useBanner.getState().hide()}
          onClick={() => {
            useBanner.getState().hide();
            if (b.convId) {
              const wide = window.matchMedia('(min-width: 820px)').matches;
              useUI.setState({ tab: 'chats' });
              if (wide) useUI.getState().open('chat', { convId: b.convId });
              else useUI.setState({ stack: [{ name: 'chat', params: { convId: b.convId }, key: 'chat-b' + b.id }] });
            }
          }}
        >
          {b.avatar ? <Avatar src={b.avatar} size={40} /> : <span className="circle-btn" style={{ width: 40, height: 40 }}>☾</span>}
          <div className="bt">
            <b>{b.title}</b>
            <span className="tt">刚刚</span>
            <p>{b.body}</p>
          </div>
        </motion.button>
      )}
    </AnimatePresence>
  );
}

function Background() {
  const bgId = useSettings((s) => s.bgId);
  const bgImage = useSettings((s) => s.bgImage);
  const bgBlur = useSettings((s) => s.bgBlur);
  const bgDim = useSettings((s) => s.bgDim);
  const src = bgSource(bgId, bgImage);
  // 全局背景同时提供给叠层页面（聊天/设置等）作底，保证玻璃下面始终是同一张图
  useEffect(() => {
    const root = document.documentElement.style;
    if (src) {
      root.setProperty('--user-photo', src);
      root.setProperty('--user-blur', `${bgBlur}px`);
      root.setProperty('--user-dim', String(bgDim));
    } else {
      root.removeProperty('--user-photo');
    }
  }, [src, bgBlur, bgDim]);
  return (
    <>
      <div className="bg-layer" />
      {!src && <div className="bg-decor" />}
      {src && <div className="bg-image" style={{ backgroundImage: src, filter: bgBlur ? `blur(${bgBlur}px)` : undefined }} />}
      {src && <div className="bg-dim" style={{ opacity: bgDim }} />}
    </>
  );
}

/** 玻璃参数 / 背景 / 主题变化 → 重新推导变量、重建亮度图、刷新边光与折射 */
function useGlassEngine(glassResolved: 'full' | 'lite' | 'off') {
  const theme = useSettings((s) => s.theme);
  const tune = useSettings((s) => s.glassTune);
  const bgId = useSettings((s) => s.bgId);
  const bgImage = useSettings((s) => s.bgImage);
  const bgDim = useSettings((s) => s.bgDim);
  const rimAdaptive = useSettings((s) => s.rimAdaptive);
  useEffect(() => {
    applyTheme(theme);
  }, [theme, tune, bgId, bgImage, bgDim]);
  useEffect(() => {
    configureRefraction(tune.refract, glassResolved);
  }, [tune.refract, glassResolved]);
  useEffect(() => {
    const t = getTheme(theme);
    let alive = true;
    void buildLumaMap({ bgId, bgImage, bgDim, themePhoto: t.photo, themeVeil: t.veil, themeSolid: t.vars['--bg-solid'] }).then((m) => {
      if (!alive || !m) return;
      if (bgId === 'custom') {
        const dark = m.average() < 0.45;
        setCustomBgDark(dark);
        applyTheme(theme);
      }
      configureRims({ enabled: rimAdaptive && glassResolved !== 'off', rim: tune.rim, angle: tune.angle });
    });
    return () => {
      alive = false;
    };
  }, [theme, bgId, bgImage, bgDim, rimAdaptive, tune.rim, tune.angle, glassResolved]);
}

export default function App() {
  const wide = useWide();
  const stack = useUI((s) => s.stack);
  const bubbleStyle = useSettings((s) => s.bubbleStyle);
  const glassMode = useSettings((s) => s.glass);
  const fontSize = useSettings((s) => s.fontSize);
  const bubbleRadius = useSettings((s) => s.bubbleRadius);
  const hasBg = useSettings((s) => !!bgSource(s.bgId, s.bgImage));
  const playing = usePlayer((s) => !!s.currentId && s.playing);
  const [glassResolved, setGlassResolved] = useState<'full' | 'lite' | 'off'>('lite');
  useGlassEngine(glassResolved);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.bubble = bubbleStyle;
    const nav = navigator as Navigator & { deviceMemory?: number };
    const backdrop = typeof CSS !== 'undefined' && !!CSS.supports && (CSS.supports('backdrop-filter', 'blur(1px)') || CSS.supports('-webkit-backdrop-filter', 'blur(1px)'));
    const g = resolveGlass(glassMode, { cores: nav.hardwareConcurrency, memory: nav.deviceMemory, backdrop, android: /Android/i.test(navigator.userAgent) });
    root.dataset.glass = g;
    setGlassResolved(g);
    root.style.setProperty('--fs', `${fontSize}px`);
  }, [bubbleStyle, fontSize, glassMode]);
  useEffect(() => {
    // 主题自带圆角时（如银缎/经典）不覆盖
    const theme = document.documentElement.dataset.theme;
    if (!['satin', 'classic', 'pixel'].includes(theme ?? '')) document.documentElement.style.setProperty('--bubble-radius', `${bubbleRadius}px`);
  });

  const topName = stack[stack.length - 1]?.name;
  const tab = useUI((s) => s.tab);
  const onMusic = topName === 'music' || topName === 'call' || topName === 'memory' || (!topName && tab === 'home');

  return (
    <div className={`app ${hasBg ? 'has-bg-image' : ''}`}>
      <Background />
      <div className="shell">
        {wide ? (
          <div className="split">
            <aside className="pane-left">
              <TabRoot wide />
              <TabBar />
            </aside>
            <main className="pane-right">
              <AnimatePresence initial={false}>
                {stack.length === 0 && tab === 'home' && (
                  <motion.div key="island" className="layer" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    <IslandLazy />
                  </motion.div>
                )}
                {stack.length === 0 && tab !== 'home' && (
                  <motion.div key="ph" className="placeholder" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    <span className="script">Muse</span>
                    <span style={{ letterSpacing: 3 }}>选一个会话开始聊天吧</span>
                  </motion.div>
                )}
                {stack.map((r, i) => (
                  <StackLayer key={r.key} route={r} wide index={i} depth={stack.length} />
                ))}
              </AnimatePresence>
            </main>
          </div>
        ) : (
          <div className="phone">
            <div className="layer base-layer" aria-hidden={stack.length > 0 || undefined}>
              <TabRoot wide={false} />
              <TabBar />
            </div>
            <AnimatePresence initial={false}>
              {stack.map((r, i) => (
                <StackLayer key={r.key} route={r} wide={false} index={i} depth={stack.length} />
              ))}
            </AnimatePresence>
          </div>
        )}
      </div>
      {/* v1.3：去掉 App 内“灵动岛”，系统层（通知栏 / 流体云 / 锁屏）由 MediaSession 接管；
          App 内只在主界面、正在播放时显示可拖动迷你播放器 */}
      {playing && !onMusic && stack.length === 0 && <MiniPlayer />}
      <Banner />
      <ImageViewer />
      <AvatarCropHost />
      <Toasts />
      <DialogHost />
    </div>
  );
}
