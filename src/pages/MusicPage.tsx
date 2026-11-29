import { AnimatePresence, motion, useMotionValue, animate, useDragControls } from 'framer-motion';
import { useEffect, useMemo, useRef, useState } from 'react';
import { usePlayer } from '../music/player';
import { currentLineIndex } from '../music/lrc';
import { useSettings } from '../store/settings';
import { useChat } from '../store/chat';
import { useUI, toast } from '../store/ui';
import { Avatar, Sheet, Slider, Tap } from '../components/ui';
import { Disc } from '../components/Music';
import { IBack, IPlus, IPlay, IPause, IPrev, INext, ILoop, IShuffle, IMore, IHeadphone, IMusic, IChevron } from '../components/Icons';
import { formatDuration, pickFiles, resizeImage, uid, fileToText } from '../lib/util';
import { kvGet, kvSet } from '../db';
import type { LyricNote, Track } from '../types';
import { shareNowPlaying } from '../engine/chatEngine';
import { DEFAULT_CHARACTER_ID } from '../engine/prompt';
import { addDemoTrack } from '../music/demo';

type DeckTab = 'rec' | 'list' | 'heart' | 'echo';

const Flower = ({ on }: { on?: boolean }) => (
  <svg viewBox="0 0 24 24" width="20" height="20">
    {[0, 72, 144, 216, 288].map((r) => (
      <ellipse key={r} cx="12" cy="7" rx="3.6" ry="4.6" transform={`rotate(${r} 12 12)`} fill={on ? '#ef7fa0' : 'none'} stroke="#ef7fa0" strokeWidth="1.3" />
    ))}
    <circle cx="12" cy="12" r="2.2" fill={on ? '#ffd1dd' : '#ef7fa0'} />
  </svg>
);

/** 扇形可滑动卡片选曲（参考 93174 “可以滚动的卡片选曲”） */
function Carousel({ tracks, onPick }: { tracks: Track[]; onPick: (t: Track) => void }) {
  const curId = usePlayer((s) => s.currentId);
  const [idx, setIdx] = useState(() => Math.max(0, tracks.findIndex((t) => t.id === curId)));
  const drag = useMotionValue(0);
  const [dx, setDx] = useState(0);
  useEffect(() => drag.on('change', (v) => setDx(v)), [drag]);
  if (!tracks.length) return null;
  const go = (d: number) => setIdx((i) => Math.min(tracks.length - 1, Math.max(0, i + d)));
  return (
    <motion.div
      className="carousel"
      onPanEnd={(_, info) => {
        if (info.offset.x < -50) go(1);
        else if (info.offset.x > 50) go(-1);
        animate(drag, 0, { type: 'spring', stiffness: 400, damping: 34 });
      }}
      onPan={(_, info) => drag.set(info.offset.x)}
    >
      {tracks.map((t, i) => {
        const off = i - idx + dx / 170;
        if (Math.abs(off) > 3.5) return null;
        return (
          <motion.button
            key={t.id}
            className="cc"
            animate={{ x: off * 96, rotateY: -off * 16, rotateZ: off * 7, scale: 1 - Math.min(0.24, Math.abs(off) * 0.08), y: off * off * 7, opacity: 1 - Math.min(0.55, Math.abs(off) * 0.16) }}
            transition={dx ? { duration: 0 } : { type: 'spring', stiffness: 300, damping: 30 }}
            style={{ zIndex: 10 - Math.round(Math.abs(off) * 2) }}
            onClick={() => (i === idx ? onPick(t) : setIdx(i))}
          >
            <div className="cv">{t.cover ? <img src={t.cover} alt="" /> : <IMusic style={{ width: 40, height: 40 }} />}</div>
            <div className="cm">
              <b>{t.title}</b>
              <span>{t.artist}</span>
            </div>
          </motion.button>
        );
      })}
    </motion.div>
  );
}

/** 滚动歌词（参考 93209：每换一句整体上移一行，当前句加粗放大） */
function Lyrics({ onTap, height = 260, align = 'center' }: { onTap?: () => void; height?: number; align?: 'center' | 'left' }) {
  const lyrics = usePlayer((s) => s.lyrics);
  const position = usePlayer((s) => s.position);
  const cur = currentLineIndex(lyrics, position);
  const LH = 34;
  if (!lyrics.length)
    return (
      <div className="lyrics" style={{ height, display: 'grid', placeItems: 'center' }} onClick={onTap}>
        <p style={{ height: 'auto', lineHeight: 1.8 }}>暂无歌词 · 在 ⋯ 里导入 .lrc</p>
      </div>
    );
  return (
    <div className={`lyrics ${align === 'left' ? 'left' : ''}`} style={{ height }} onClick={onTap}>
      <motion.div className="inner" animate={{ y: height / 2 - LH / 2 - Math.max(0, cur) * LH }} transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}>
        {lyrics.map((l, i) => (
          <p key={i} className={i === cur ? 'cur' : ''} onClick={(e) => { e.stopPropagation(); usePlayer.getState().seek(l.time); }}>
            {l.text || '♪'}
          </p>
        ))}
      </motion.div>
    </div>
  );
}

/** 黑胶 + 拍立得（参考 93209 后半段：照片从唱片后滑出、带回弹） */
function DiscStage({ track, playing, onTap }: { track?: Track; playing: boolean; onTap: () => void }) {
  return (
    <div className="disc-stage" onClick={onTap}>
      <motion.div className="polaroid" initial={{ x: 10, y: -10, rotate: 0, opacity: 0 }} animate={{ x: 70, y: -60, rotate: -6, opacity: 1 }} transition={{ type: 'spring', stiffness: 120, damping: 14, delay: 0.05 }}>
        <div>{track?.cover && <img src={track.cover} alt="" />}</div>
        <small>{track?.artist}</small>
      </motion.div>
      <motion.div className="polaroid" initial={{ x: 0, y: 0, rotate: 0, opacity: 0 }} animate={{ x: -78, y: 62, rotate: 14, opacity: 1 }} transition={{ type: 'spring', stiffness: 110, damping: 12, delay: 0.35 }}>
        <div>{track?.cover && <img src={track.cover} alt="" style={{ filter: 'grayscale(1)' }} />}</div>
        <small>{track?.title}</small>
      </motion.div>
      <motion.div initial={{ scale: 0.85, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 200, damping: 20 }}>
        <Disc cover={track?.cover} size={236} spinning={playing} />
      </motion.div>
    </div>
  );
}

export function MusicPage() {
  const p = usePlayer();
  const s = useSettings();
  const chat = useChat();
  const t = p.current();
  const [tab, setTab] = useState<DeckTab>('rec');
  const [view, setView] = useState<'disc' | 'lyrics'>('disc');
  const [np, setNp] = useState(false);
  const npDrag = useDragControls();
  const [menu, setMenu] = useState<Track | null>(null);
  const [notes, setNotes] = useState<LyricNote[]>([]);
  const partner = chat.characters[DEFAULT_CHARACTER_ID] ?? Object.values(chat.characters)[0];
  const seekRef = useRef<number | null>(null);
  const [seekVal, setSeekVal] = useState<number | null>(null);

  useEffect(() => {
    void kvGet<LyricNote[]>('lyricNotes', []).then(setNotes);
  }, []);

  const liked = useMemo(() => p.tracks.filter((x) => x.liked), [p.tracks]);

  const importLocal = async () => {
    const files = await pickFiles('audio/*,.mp3,.m4a,.flac,.wav,.ogg,.lrc', true);
    if (!files.length) return;
    const n = await p.importFiles(files);
    toast(n ? `导入了 ${n} 首歌 ♪` : '没有可导入的音频文件', n ? 'success' : 'error');
  };
  const addUrl = async () => {
    const url = await useUI.getState().prompt('添加网络歌曲', { placeholder: 'https://…/song.mp3', message: '粘贴音频直链（mp3 / m4a / ogg）' });
    if (!url) return;
    if (!/^https?:\/\//.test(url.trim())) return toast('链接需以 http(s):// 开头', 'error');
    const title = (await useUI.getState().prompt('歌名', { placeholder: 'Mind Games' })) ?? '';
    const artist = (await useUI.getState().prompt('歌手', { placeholder: 'Sickick' })) ?? '';
    await p.addUrl(url.trim(), title, artist);
    toast('已添加', 'success');
  };
  const saveNote = async () => {
    const line = p.currentLyric();
    if (!t || !line) return toast('当前没有歌词可以收藏', 'error');
    const note = await useUI.getState().prompt('留声 · 收藏这句歌词', { message: `“${line}”`, placeholder: '写点想法（可选）' });
    if (note === null) return;
    const list = [{ id: uid('n_'), text: line, title: t.title, artist: t.artist, note: note.trim(), createdAt: Date.now() }, ...notes];
    setNotes(list);
    await kvSet('lyricNotes', list);
    toast('已收进留声 ✿', 'success');
  };

  const pct = p.duration ? ((seekVal ?? p.position) / p.duration) * 100 : 0;
  const hours = (p.listenedSec / 3600).toFixed(p.listenedSec < 3600 ? 1 : 0);

  // 正在播放（唱片页）作为从底部升起的全屏层；安卓返回键先关它
  useEffect(() => {
    if (!np) return;
    const id = useUI.getState().pushOverlay(() => setNp(false));
    return () => useUI.getState().removeOverlay(id);
  }, [np]);

  return (
    <div className="page deck-page">
      <div className="page-header">
        <Tap className="circle-btn" scale={0.88} onClick={() => useUI.getState().pop()}>
          <IBack />
        </Tap>
        <div style={{ flex: 1, textAlign: 'center' }}>
          <span className="script" style={{ fontSize: 34 }}>
            Music Deck
          </span>
        </div>
        <Tap className="circle-btn" scale={0.88} onClick={() => setMenu({} as Track)}>
          <IPlus />
        </Tap>
      </div>
      <div className="page-body deck-body">
        {/* 用户卡（参考 93174）：带小兔耳的头像 + 名字 + 心情 */}
        <motion.div className="deck-profile" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}>
          <div className="deck-ava">
            <i className="ear l" />
            <i className="ear r" />
            <Avatar src={s.userAvatar} size={86} ring />
          </div>
          <div className="nm">{s.userName}</div>
          <div className="mood">✧✕ {s.moodLine} ✕✧</div>
        </motion.div>
        <div className="deck-chips">
          {(
            [
              ['list', '我喜欢的音乐', p.tracks.length, p.tracks[0]],
              ['heart', '心动', liked.length, liked[0]],
            ] as [DeckTab, string, number, Track | undefined][]
          ).map(([k, label, n, cv]) => (
            <Tap key={k} className={`deck-chip ${tab === k ? 'on' : ''}`} scale={0.96} onClick={() => setTab(k)}>
              <span className="cv">{cv?.cover ? <img src={cv.cover} alt="" /> : <IMusic />}</span>
              <span className="tx">
                <b>{label}</b>
                <small>{n} 首</small>
              </span>
            </Tap>
          ))}
        </div>

        {!t && (
          <div className="empty">
            <span className="kao">♪(´ε｀ )</span>
            还没有歌。导入本地音乐、添加网络链接，或先听一首内置的小曲子
            <div className="btn-row" style={{ justifyContent: 'center' }}>
              <Tap className="btn primary" onClick={importLocal}>
                导入本地音乐
              </Tap>
              <Tap className="btn" onClick={addUrl}>
                添加链接
              </Tap>
              <Tap
                className="btn"
                onClick={async () => {
                  const id = await addDemoTrack();
                  await p.load();
                  void p.play(id);
                }}
              >
                试听示例
              </Tap>
            </div>
          </div>
        )}

        {/* 选曲 */}
        <div className="deck-tabs" style={{ marginTop: 16 }}>
          {(
            [
              ['rec', '◇ 推荐'],
              ['list', '≡ 歌单'],
              ['heart', '❀ 心动'],
              ['echo', '✎ 留声'],
            ] as [DeckTab, string][]
          ).map(([k, l]) => (
            <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
              {l}
              {tab === k && <motion.i layoutId="deck-ul" className="ul" />}
            </button>
          ))}
        </div>
        <AnimatePresence mode="wait">
          <motion.div key={tab} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}>
            {tab === 'rec' &&
              (p.tracks.length ? (
                <>
                  <Carousel tracks={p.tracks} onPick={(x) => (x.id === p.currentId ? setNp(true) : void p.play(x.id))} />
                  {t && (
                    <div className="deck-lyrics" onClick={() => setNp(true)}>
                      <Lyrics height={150} align="left" />
                    </div>
                  )}
                </>
              ) : (
                <div className="empty">歌单还是空的</div>
              ))}
            {(tab === 'list' || tab === 'heart') && (
              <div>
                <div className="section-title" style={{ marginTop: 6 }}>
                  <span className="en">{tab === 'list' ? 'Playlist' : 'Hearts'}</span>
                  {tab === 'list' ? '歌单' : '心动'} · {(tab === 'list' ? p.tracks : liked).length} SONGS
                </div>
                {(tab === 'list' ? p.tracks : liked).map((x, i) => (
                  <motion.button key={x.id} className={`track-item ${x.id === p.currentId ? 'cur' : ''}`} onClick={() => void p.play(x.id)} whileTap={{ scale: 0.98 }} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.03 }}>
                    <span className="idx">{x.id === p.currentId && p.playing ? <span className="eq"><i /><i /><i /></span> : String(i + 1).padStart(2, '0')}</span>
                    <div className="tm">
                      <b>{x.title}</b>
                      <span>{x.artist}</span>
                    </div>
                    <span className="du">{x.duration ? formatDuration(x.duration) : x.source === 'url' ? '在线' : ''}</span>
                    <span className="icon-btn" style={{ width: 30, height: 30 }} onClick={(e) => { e.stopPropagation(); setMenu(x); }}>
                      <IMore />
                    </span>
                  </motion.button>
                ))}
                {tab === 'heart' && !liked.length && <div className="empty">点 ✿ 把喜欢的歌放进心动</div>}
              </div>
            )}
            {tab === 'echo' && (
              <div>
                <div className="section-title" style={{ marginTop: 6 }}>
                  <span className="en">Echoes</span>留声 · {notes.length} NOTES
                </div>
                {notes.map((n, i) => (
                  <motion.div key={n.id} className={`note-item ${i % 2 ? 'r' : ''}`} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.08, duration: 0.4 }}>
                    <b>{n.text}</b>
                    {n.note && <span>{n.note}</span>}
                    <i>— {n.title}</i>
                  </motion.div>
                ))}
                {!notes.length && <div className="empty">在歌词页点 🎧 收藏正在唱的那句</div>}
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* 底部迷你播放条（参考 93174）：唱片 + 歌名 + ✿，暂停键单独成圆 */}
      {t && (
        <motion.div className="deck-mini" initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ type: 'spring', stiffness: 380, damping: 32, delay: 0.1 }}>
          <motion.button className="pill" whileTap={{ scale: 0.97 }} onClick={() => setNp(true)}>
            <Disc cover={t.cover} size={38} spinning={p.playing} />
            <span className="mt">
              <b>{t.title}</b>
              <span>{t.artist}</span>
            </span>
            <span
              className="fl"
              onClick={(e) => {
                e.stopPropagation();
                p.toggleLike(t.id);
              }}
            >
              <Flower on={t.liked} />
            </span>
          </motion.button>
          <Tap className="pp" scale={0.85} onClick={p.toggle}>
            {p.playing ? <IPause /> : <IPlay />}
          </Tap>
        </motion.div>
      )}

      <AnimatePresence>
        {np && t && (
          <motion.div
            className="np-sheet"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 300, damping: 36 }}
            drag="y"
            dragListener={false}
            dragControls={npDrag}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.7 }}
            onDragEnd={(_, i) => (i.offset.y > 110 || i.velocity.y > 600) && setNp(false)}
          >
            <div className="page-header" onPointerDown={(e) => npDrag.start(e)} style={{ touchAction: 'none' }}>
              <Tap className="circle-btn" scale={0.88} onClick={() => setNp(false)}>
                <IChevron style={{ transform: 'rotate(90deg)' }} />
              </Tap>
              <div className="np-head">
                <span className="script">Disc</span>
                <small>唱片 · DISC · NOW PLAYING</small>
              </div>
              <Tap className="circle-btn" scale={0.88} onClick={() => setMenu(t)}>
                <IMore />
              </Tap>
            </div>
            <div className="page-body" style={{ paddingTop: 0 }}>
        <div className="together">
          <Avatar src={s.userAvatar} size={46} ring />
          <div className="cable">
            <IHeadphone />
          </div>
          <Avatar src={partner?.avatar} size={46} ring />
        </div>
        <div className="center small muted" style={{ letterSpacing: 2, marginTop: -6 }}>
          {s.userName} & {partner?.name} 一起听了 {hours} 小时 · <span className="serif" style={{ fontStyle: 'italic' }}>{s.moodLine}</span>
        </div>

            <div style={{ marginTop: 6 }}>
            <AnimatePresence mode="wait" initial={false}>
              {view === 'disc' ? (
                <motion.div key="disc" initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.97 }} transition={{ duration: 0.35 }}>
                  <DiscStage track={t} playing={p.playing} onTap={() => setView('lyrics')} />
                </motion.div>
              ) : (
                <motion.div key="ly" className="player-stage" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.35 }}>
                  <Lyrics onTap={() => setView('disc')} height={330} />
                  <div className="vctrl">
                    <Tap scale={0.85} onClick={() => p.toggleLike(t.id)} className="like-flower">
                      <Flower on={t.liked} />
                    </Tap>
                    <Tap scale={0.85} onClick={p.prev}>
                      <IPrev />
                    </Tap>
                    <Tap scale={0.85} onClick={() => void saveNote()} title="留声">
                      <IHeadphone />
                    </Tap>
                    <Tap scale={0.85} onClick={() => p.next()}>
                      <INext />
                    </Tap>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
            <div className="np-title">
              <div className="tt">
                <motion.b key={t.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
                  {t.title}
                </motion.b>
                <span>{t.artist}</span>
              </div>
              <Tap className="round-btn like-flower" scale={0.85} onClick={() => p.toggleLike(t.id)} style={{ width: 42, height: 42 }}>
                <motion.span key={String(t.liked)} initial={{ scale: 0.4, rotate: -40 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 500, damping: 14 }} style={{ display: 'grid' }}>
                  <Flower on={t.liked} />
                </motion.span>
              </Tap>
              <Tap className="round-btn" scale={0.85} onClick={() => setMenu(t)} style={{ width: 42, height: 42 }}>
                <IMore />
              </Tap>
            </div>
            <div className="seek" style={{ marginTop: 8 }}>
              <Slider
                value={seekVal ?? p.position}
                min={0}
                max={p.duration || 1}
                step={0.5}
                onChange={(v) => {
                  setSeekVal(v);
                  if (seekRef.current) clearTimeout(seekRef.current);
                  seekRef.current = window.setTimeout(() => {
                    p.seek(v);
                    setSeekVal(null);
                  }, 160);
                }}
              />
              <div className="times">
                <span>{formatDuration(seekVal ?? p.position)}</span>
                <span style={{ opacity: 0.6 }}>{pct.toFixed(0)}%</span>
                <span>{formatDuration(p.duration)}</span>
              </div>
            </div>
            <div className="controls">
              <Tap className="round-btn" scale={0.85} onClick={() => p.setMode(p.mode === 'loop' ? 'one' : p.mode === 'one' ? 'shuffle' : 'loop')}>
                {p.mode === 'shuffle' ? <IShuffle /> : <span style={{ position: 'relative', display: 'grid' }}><ILoop />{p.mode === 'one' && <b style={{ position: 'absolute', fontSize: 8, left: 8, top: 6 }}>1</b>}</span>}
              </Tap>
              <Tap className="round-btn" scale={0.85} onClick={p.prev}>
                <IPrev />
              </Tap>
              <Tap className="round-btn big" scale={0.85} onClick={p.toggle}>
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span key={String(p.playing)} initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.5, opacity: 0 }} transition={{ duration: 0.15 }} style={{ display: 'grid' }}>
                    {p.playing ? <IPause /> : <IPlay />}
                  </motion.span>
                </AnimatePresence>
              </Tap>
              <Tap className="round-btn" scale={0.85} onClick={() => p.next()}>
                <INext />
              </Tap>
              <Tap
                className="round-btn"
                scale={0.85}
                onClick={async () => {
                  const convId = chat.activeConvId ?? chat.conversations.find((c) => c.kind === 'single')?.id;
                  if (!convId) return toast('先和角色开始一个聊天吧', 'error');
                  s.set({ listenTogether: true });
                  await shareNowPlaying(convId, true);
                  toast(`已邀请 ${partner?.name ?? 'TA'} 一起听 ♪`, 'success');
                }}
                style={{ color: s.listenTogether ? 'var(--accent)' : undefined }}
              >
                <IHeadphone />
              </Tap>
            </div>
            {p.error && <div className="test-result bad">{p.error}</div>}
          </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <Sheet open={!!menu} onClose={() => setMenu(null)}>
        <div className="menu-list">
          {menu && !menu.id && (
            <>
              <button onClick={() => { setMenu(null); void importLocal(); }}>
                <span className="ico">♪</span>导入本地音乐（可同时选 .lrc）
              </button>
              <button onClick={() => { setMenu(null); void addUrl(); }}>
                <span className="ico">⌁</span>添加网络歌曲链接
              </button>
              <button onClick={async () => { setMenu(null); const id = await addDemoTrack(); await p.load(); void p.play(id); }}>
                <span className="ico">✧</span>添加内置示例曲
              </button>
            </>
          )}
          {menu?.id && (
            <>
              <button
                onClick={async () => {
                  const m = menu;
                  setMenu(null);
                  const [f] = await pickFiles('.lrc,text/plain');
                  if (f) {
                    await p.attachLrc(m.id, await fileToText(f));
                    toast('歌词已导入', 'success');
                  }
                }}
              >
                <span className="ico">≡</span>导入歌词 .lrc
              </button>
              <button
                onClick={async () => {
                  const m = menu;
                  setMenu(null);
                  const lrc = await useUI.getState().prompt('粘贴 LRC 歌词', { multiline: true, value: m.lrc ?? '', placeholder: '[00:12.30]第一句歌词' });
                  if (lrc !== null) await p.attachLrc(m.id, lrc);
                }}
              >
                <span className="ico">✎</span>粘贴/编辑歌词
              </button>
              <button
                onClick={async () => {
                  const m = menu;
                  setMenu(null);
                  const [f] = await pickFiles('image/*');
                  if (f) await p.setCover(m.id, await resizeImage(f, 600, 0.85, true));
                }}
              >
                <span className="ico">◐</span>设置封面
              </button>
              <button className="danger" onClick={async () => { const m = menu; setMenu(null); if (await useUI.getState().confirm(`移除《${m.title}》？`)) await p.remove(m.id); }}>
                <span className="ico">✕</span>从歌单移除
              </button>
            </>
          )}
        </div>
      </Sheet>
    </div>
  );
}
