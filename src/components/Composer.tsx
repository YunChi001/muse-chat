import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { ICloudRain, IHand, IImage, IMusic, IPhone, IPlus, ISend, ISmile, IStar, IClose } from './Icons';
import { Sheet, Tap } from './ui';
import type { Character, Message, Sticker } from '../types';
import { StickerPanel } from './StickerPanel';
import { VoiceRecorder, type Recording } from '../lib/recorder';
import { pickFiles } from '../lib/util';
import { toast, useUI } from '../store/ui';

export type TrayAction = 'image' | 'music' | 'nudge' | 'call' | 'stickers-manage' | 'location' | 'schedule';

interface Props {
  disabled?: boolean;
  onSend: (text: string, mentions?: string[]) => void;
  onKaomoji: (k: string) => void;
  onSticker: (s: Sticker) => void;
  onAction: (a: TrayAction) => void;
  onFiles?: (files: File[]) => void;
  onVoice?: (r: Recording) => void;
  onTyping: () => void;
  replyTo: Message | null;
  onCancelReply: () => void;
  replyName?: string;
  /** 草稿（v1.3） */
  draft?: string;
  onDraft?: (t: string) => void;
  /** 群聊成员（@ 提及） */
  members?: Character[];
  /** 编辑中的消息 */
  editing?: Message | null;
  onCancelEdit?: () => void;
  onSchedule?: (text: string) => void;
}

const IMic = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
  </svg>
);
const IKeyboard = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round">
    <rect x="3" y="6" width="18" height="12" rx="3" />
    <path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10" />
  </svg>
);

export function Composer(p: Props) {
  const [text, setText] = useState(p.draft ?? '');
  const [panel, setPanel] = useState<'none' | 'stk'>('none');
  const [tray, setTray] = useState(false);
  const [voiceMode, setVoiceMode] = useState(false);
  const [rec, setRec] = useState<{ cancel: boolean; level: number; t: number } | null>(null);
  const recorder = useRef<VoiceRecorder | null>(null);
  const startY = useRef(0);
  const recTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  const sendPress = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sendLong = useRef(false);
  // 表情面板打开时，返回键先收起面板，而不是退出聊天（v1.3 审查修复）
  useEffect(() => {
    if (panel === 'none') return;
    const id = useUI.getState().pushOverlay(() => setPanel('none'));
    return () => useUI.getState().removeOverlay(id);
  }, [panel]);

  useEffect(() => {
    if (p.editing) {
      setText(p.editing.content);
      ta.current?.focus();
    }
  }, [p.editing?.id]);

  // 自动增高
  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    if (!text) {
      // 空输入：回到单行高度（占位符换行不应把输入框撑高）
      el.style.height = '';
      return;
    }
    el.style.height = 'auto';
    el.style.height = Math.min(120, el.scrollHeight) + 'px';
  }, [text, voiceMode]);

  const mentionQuery = p.members?.length ? /@([^\s@]{0,8})$/.exec(text)?.[1] : undefined;
  const mentionList = mentionQuery !== undefined ? (p.members ?? []).filter((m) => m.name.toLowerCase().includes(mentionQuery.toLowerCase())) : [];

  const update = (t: string) => {
    setText(t);
    p.onDraft?.(t);
  };

  const send = () => {
    const t = text.trim();
    if (!t) return;
    const mentions = (p.members ?? []).filter((m) => t.includes(`@${m.name}`)).map((m) => m.id);
    p.onSend(t, mentions.length ? mentions : undefined);
    update('');
    ta.current?.focus();
  };

  const pick = async (accept: string, multiple: boolean, capture?: string) => {
    setTray(false);
    const files = await pickFiles(accept, multiple, capture);
    if (files.length) p.onFiles?.(files);
  };

  /* ---- 按住说话：上滑取消 ---- */
  const recStart = async (e: React.PointerEvent) => {
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    if (!VoiceRecorder.supported()) {
      toast('当前环境不支持录音', 'error');
      return;
    }
    startY.current = e.clientY;
    const r = new VoiceRecorder();
    recorder.current = r;
    setRec({ cancel: false, level: 0, t: 0 });
    try {
      await r.start();
      recTimer.current = setInterval(() => {
        setRec((s) => (s ? { ...s, level: r.level, t: r.elapsed() } : s));
        if (r.elapsed() >= 60) void recEnd();
      }, 100);
    } catch {
      recorder.current = null;
      setRec(null);
      toast('没有麦克风权限', 'error');
    }
  };
  const recMove = (e: React.PointerEvent) => {
    if (!rec) return;
    const cancel = startY.current - e.clientY > 70;
    if (cancel !== rec.cancel) setRec({ ...rec, cancel });
  };
  const recEnd = async () => {
    if (recTimer.current) clearInterval(recTimer.current);
    recTimer.current = null;
    const r = recorder.current;
    const st = rec;
    recorder.current = null;
    setRec(null);
    if (!r) return;
    if (st?.cancel) {
      r.cancel();
      toast('已取消');
      return;
    }
    try {
      const out = await r.stop();
      if (out.duration < 0.8) {
        toast('说话时间太短');
        return;
      }
      p.onVoice?.(out);
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const trayItems: { k: string; label: string; icon: React.ReactNode; act: () => void }[] = [
    { k: 'album', label: '相册', icon: <IImage />, act: () => void pick('image/*,video/*', true) },
    { k: 'camera', label: '拍照', icon: <span className="tray-emo">📷</span>, act: () => void pick('image/*', false, 'environment') },
    { k: 'video', label: '录像', icon: <span className="tray-emo">🎬</span>, act: () => void pick('video/*', false, 'environment') },
    { k: 'file', label: '文件', icon: <span className="tray-emo">📎</span>, act: () => void pick('*/*', true) },
    { k: 'voice', label: '语音', icon: <IMic />, act: () => (setTray(false), setVoiceMode(true)) },
    { k: 'stk', label: '表情包', icon: <IStar />, act: () => (setTray(false), setPanel('stk')) },
    { k: 'location', label: '位置', icon: <span className="tray-emo">📍</span>, act: () => (setTray(false), p.onAction('location')) },
    { k: 'music', label: '一起听', icon: <IMusic />, act: () => (setTray(false), p.onAction('music')) },
    { k: 'nudge', label: '拍一拍', icon: <IHand />, act: () => (setTray(false), p.onAction('nudge')) },
    { k: 'call', label: '语音通话', icon: <IPhone />, act: () => (setTray(false), p.onAction('call')) },
    { k: 'schedule', label: '定时发送', icon: <span className="tray-emo">⏰</span>, act: () => (setTray(false), p.onAction('schedule')) },
  ];

  return (
    <div className="composer-wrap">
      <AnimatePresence>
        {(p.replyTo || p.editing) && (
          <motion.div className="reply-bar" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }}>
            <span>{p.editing ? `编辑消息：${p.editing.content}` : `回复 ${p.replyName}：${p.replyTo!.content || '[附件]'}`}</span>
            <button
              onClick={() => {
                if (p.editing) {
                  p.onCancelEdit?.();
                  update('');
                } else p.onCancelReply();
              }}
              className="icon-btn"
              style={{ width: 26, height: 26 }}
            >
              <IClose />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {mentionList.length > 0 && (
          <motion.div className="mention-bar" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }}>
            {mentionList.map((m) => (
              <button key={m.id} onClick={() => update(text.replace(/@([^\s@]{0,8})$/, `@${m.name} `))}>
                @{m.name}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
      <div className="composer">
        <div className="input-pill">
          <Tap className="icon-btn" scale={0.85} onClick={() => setPanel((x) => (x === 'stk' ? 'none' : 'stk'))} aria-label="表情">
            {panel === 'stk' ? <ISmile /> : <ICloudRain />}
          </Tap>
          {voiceMode ? (
            <button className={`hold-talk ${rec ? (rec.cancel ? 'cancel' : 'on') : ''}`} onPointerDown={(e) => void recStart(e)} onPointerMove={recMove} onPointerUp={() => void recEnd()} onPointerCancel={() => void recEnd()} onContextMenu={(e) => e.preventDefault()}>
              {rec ? (rec.cancel ? '松开 取消' : '松开 发送 · 上滑取消') : '按住 说话'}
            </button>
          ) : (
            <textarea
              ref={ta}
              rows={1}
              value={text}
              placeholder="Type something..."
              onChange={(e) => {
                update(e.target.value);
                p.onTyping();
              }}
              onFocus={() => setPanel('none')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !(e.nativeEvent as any).isComposing && window.innerWidth > 700) {
                  e.preventDefault();
                  send();
                }
              }}
            />
          )}
          {!text.trim() && (
            <Tap className="icon-btn" scale={0.85} onClick={() => setVoiceMode((v) => !v)} aria-label={voiceMode ? '键盘' : '语音'}>
              {voiceMode ? <IKeyboard /> : <IMic />}
            </Tap>
          )}
        </div>
        <Tap className="plus-btn" scale={0.86} onClick={() => setTray(true)} aria-label="更多">
          <motion.span animate={{ rotate: tray ? 45 : 0 }} transition={{ type: 'spring', stiffness: 420, damping: 24 }} style={{ display: 'grid' }}>
            <IPlus />
          </motion.span>
        </Tap>
        <Tap
          className={`send-btn ${text.trim() ? '' : 'idle'}`}
          scale={0.84}
          onPointerDown={() => {
            sendLong.current = false;
            sendPress.current = setTimeout(() => {
              sendLong.current = true;
              if (text.trim()) p.onSchedule?.(text.trim());
            }, 520);
          }}
          onPointerUp={() => sendPress.current && clearTimeout(sendPress.current)}
          onPointerLeave={() => sendPress.current && clearTimeout(sendPress.current)}
          onClick={() => !sendLong.current && send()}
          aria-label="发送（长按定时发送）"
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.span key={text.trim() ? 's' : 'i'} initial={{ scale: 0.4, opacity: 0, rotate: -30 }} animate={{ scale: 1, opacity: 1, rotate: 0 }} exit={{ scale: 0.4, opacity: 0 }} transition={{ type: 'spring', stiffness: 500, damping: 26 }} style={{ display: 'grid' }}>
              <ISend />
            </motion.span>
          </AnimatePresence>
        </Tap>
      </div>
      <AnimatePresence initial={false}>
        {panel === 'stk' && (
          <motion.div key="panel" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 16 }} transition={{ duration: 0.2 }}>
            <StickerPanel onSticker={p.onSticker} onText={(t) => p.onKaomoji(t)} />
          </motion.div>
        )}
      </AnimatePresence>

      <Sheet open={tray} onClose={() => setTray(false)}>
        <div className="tray tray-sheet">
          {trayItems.map((b, i) => (
            <motion.button key={b.k} initial={{ opacity: 0, y: 12, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ delay: i * 0.025, type: 'spring', stiffness: 420, damping: 26 }} whileTap={{ scale: 0.88 }} onClick={b.act}>
              <span className="ico">{b.icon}</span>
              {b.label}
            </motion.button>
          ))}
        </div>
      </Sheet>

      <AnimatePresence>
        {rec && (
          <motion.div className={`rec-hud ${rec.cancel ? 'cancel' : ''}`} initial={{ opacity: 0, scale: 0.85 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} transition={{ type: 'spring', stiffness: 460, damping: 30 }}>
            <div className="rec-wave">
              {Array.from({ length: 21 }, (_, i) => {
                const k = Math.sin((i / 20) * Math.PI);
                return <i key={i} style={{ transform: `scaleY(${0.15 + Math.min(1, rec.level * 2.6) * k * (0.6 + ((i * 37) % 10) / 25)})` }} />;
              })}
            </div>
            <b>{rec.cancel ? '松开手指，取消发送' : `${Math.floor(rec.t)}″  上滑取消`}</b>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
