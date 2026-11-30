import { motion, useMotionValue, useTransform, animate } from 'framer-motion';
import { memo, useRef } from 'react';
import { MediaGrid, VoiceBubble, FileBubble, AudioFileBubble } from './Media';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { Capacitor } from '@capacitor/core';
import type { Character, Message } from '../types';
import { Avatar } from './ui';
import { ThoughtBlock } from './ThoughtBlock';
import { MusicCard } from './Music';
import { periodTime } from '../lib/format';

function renderMentions(node: React.ReactNode): React.ReactNode {
  if (typeof node !== 'string' || !node.includes('@')) return node;
  return node.split(/(@[^\s@，。！？,.!?]{1,12})/g).map((part, i) => (part.startsWith('@') ? <b key={i} className="mention">{part}</b> : part));
}

const Tail = () => (
  <svg className="tail" viewBox="0 0 14 16" aria-hidden>
    <path d="M14 1 C13.4 7.5 10.5 12.6 1.2 15.6 C6.5 16.6 11.2 15.4 14 13.2 Z" fill="currentColor" />
  </svg>
);

interface Props {
  msg: Message;
  sender?: Character;
  userAvatar: string;
  showAvatar: boolean;
  showTime: boolean;
  showName: boolean;
  tail: boolean;
  receipt?: string;
  animateIn: boolean;
  onMenu: (m: Message, rect?: DOMRect) => void;
  onAvatar?: (m: Message) => void;
  /** 双击头像：拍一拍 */
  onAvatarDouble?: (m: Message) => void;
  onRetry?: () => void;
  highlight?: string;
  /** 右滑 / 左滑回复 */
  onSwipeReply?: (m: Message) => void;
  onReact?: (m: Message, emoji: string) => void;
  /** 多选模式 */
  selecting?: boolean;
  selected?: boolean;
  onToggleSelect?: (m: Message) => void;
  onRecallEdit?: (m: Message) => void;
  meName?: string;
}

function buzz() {
  if (Capacitor.isNativePlatform()) void Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
  else navigator.vibrate?.(8);
}

function highlightText(text: string, q?: string) {
  if (!q) return text;
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return text;
  return (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  );
}

/** 气泡入场：AI 从左下角、自己从右下角弹出（spring，轻微 overshoot） */
const enter = (me: boolean) => ({
  initial: { opacity: 0, scale: 0.72, y: 14, x: me ? 10 : -10 },
  animate: { opacity: 1, scale: 1, y: 0, x: 0 },
  transition: { type: 'spring' as const, stiffness: 520, damping: 30, mass: 0.75 },
});

export const MessageItem = memo(function MessageItem(p: Props) {
  const { msg } = p;
  const me = msg.senderId === 'me';
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  if (msg.recalled) {
    return (
      <div className="sys-msg recalled">
        <span>
          {me ? '你' : p.sender?.name ?? '对方'}撤回了一条消息
          {me && msg.type === 'text' && p.onRecallEdit && <button onClick={() => p.onRecallEdit!(msg)}>重新编辑</button>}
        </span>
      </div>
    );
  }

  if (msg.type === 'system') {
    const err = msg.status === 'error';
    return (
      <motion.div className={`sys-msg ${err ? 'err' : ''}`} initial={p.animateIn ? { opacity: 0, y: 8 } : false} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
        <span>
          {msg.content}
          {err && p.onRetry && <button onClick={p.onRetry}>重试</button>}
        </span>
      </motion.div>
    );
  }

  const bubbleRef = useRef<HTMLDivElement>(null);
  const startPress = () => {
    if (p.selecting) return;
    timer.current = setTimeout(() => {
      buzz();
      p.onMenu(msg, bubbleRef.current?.getBoundingClientRect());
    }, 420);
  };
  // 滑动回复（Telegram 式：拖动跟手，过阈值震动一下，松手回弹）
  const dx = useMotionValue(0);
  const replyIcon = useTransform(dx, (v) => Math.min(1, Math.abs(v) / 64));
  const crossed = useRef(false);
  const lastTap = useRef(0);
  const endPress = () => {
    if (timer.current) clearTimeout(timer.current);
  };

  let bubble: React.ReactNode;
  if (msg.type === 'music' && msg.music) {
    bubble = <MusicCard music={msg.music} />;
  } else if (msg.type === 'media' && msg.attachments?.length) {
    bubble = <MediaGrid msg={msg} />;
  } else if (msg.type === 'voice' && msg.attachments?.[0]) {
    bubble = <VoiceBubble a={msg.attachments[0]} me={me} />;
  } else if (msg.type === 'file' && msg.attachments?.length) {
    bubble = (
      <div className="file-stack">
        {msg.attachments.map((a) => (a.kind === 'audio' ? <AudioFileBubble key={a.id} a={a} me={me} /> : <FileBubble key={a.id} a={a} me={me} />))}
      </div>
    );
  } else if (msg.type === 'image' && msg.image) {
    bubble = (
      <div className={`bubble img ${me ? 'me' : 'ai'}`}>
        <img src={msg.image} alt="" />
      </div>
    );
  } else if (msg.type === 'sticker' && msg.image) {
    bubble = (
      <div className={`bubble stk-img ${me ? 'me' : 'ai'}`}>
        <img src={msg.image} alt={msg.content} />
      </div>
    );
  } else {
    bubble = (
      <div className={`bubble ${me ? 'me' : 'ai'} ${msg.type === 'sticker' ? 'sticker' : ''} ${msg.type === 'sticker' && msg.content.length <= 4 ? 'big-emoji' : ''}`}>
        <span>
          {msg.forwardedFrom && <span className="fwd">转发自 {msg.forwardedFrom}</span>}
          {msg.quote && <span className="quote">「{msg.quote.name}」{msg.quote.text}</span>}
          {renderMentions(highlightText(msg.content, p.highlight))}
          {msg.editedAt && <em className="edited">已编辑</em>}
        </span>
        {p.tail && <Tail />}
      </div>
    );
  }

  const anim = p.animateIn ? enter(me) : {};
  const press = {
    onPointerDown: startPress,
    onPointerUp: endPress,
    onPointerLeave: endPress,
    onPointerCancel: endPress,
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      p.onMenu(msg, bubbleRef.current?.getBoundingClientRect());
    },
  };
  const reactions = Object.entries(msg.reactions ?? {}).filter(([, ids]) => ids.length);
  const canSwipe = !!p.onSwipeReply && !p.selecting;
  return (
    <div
      className={`msg-row ${me ? 'me' : 'ai'}${p.showAvatar && p.showTime ? ' with-tm' : ''}${p.selecting ? ' selecting' : ''}${p.selected ? ' selected' : ''}`}
      data-mid={msg.id}
      onClick={p.selecting ? () => p.onToggleSelect?.(msg) : undefined}
    >
      {p.selecting && <span className={`sel-dot ${p.selected ? 'on' : ''}`} />}
      <div className="av-col">
        {p.showAvatar ? (
          <>
            <Avatar
              src={me ? p.userAvatar : p.sender?.avatar}
              size={44}
              onClick={() => {
                // 双击头像 = 拍一拍（微信）；单击打开资料
                const now = Date.now();
                if (now - lastTap.current < 320) {
                  lastTap.current = 0;
                  buzz();
                  p.onAvatarDouble?.(msg);
                } else {
                  lastTap.current = now;
                  setTimeout(() => lastTap.current && Date.now() - lastTap.current >= 320 && p.onAvatar?.(msg), 330);
                }
              }}
            />
            {p.showTime && <span className="tm">{periodTime(msg.createdAt)}</span>}
          </>
        ) : null}
      </div>
      <div className="msg-col">
        {p.showName && !me && <div className="sender-name">{p.sender?.name}</div>}
        <div className="bubble-wrap">
          {msg.thought && <ThoughtBlock thought={msg.thought} />}
          <motion.div
            ref={bubbleRef}
            className="swipe-wrap"
            style={{ x: dx, maxWidth: '100%' }}
            drag={canSwipe ? 'x' : false}
            dragDirectionLock
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={me ? { left: 0.35, right: 0 } : { left: 0, right: 0.35 }}
            dragSnapToOrigin
            onDrag={(_, info) => {
              const hit = Math.abs(info.offset.x) > 64;
              if (hit && !crossed.current) buzz();
              crossed.current = hit;
            }}
            onDragEnd={(_, info) => {
              if (Math.abs(info.offset.x) > 64) p.onSwipeReply?.(msg);
              crossed.current = false;
              void animate(dx, 0, { type: 'spring', stiffness: 600, damping: 28 });
            }}
          >
            <motion.span className={`swipe-reply ${me ? 'l' : 'r'}`} style={{ opacity: replyIcon, scale: replyIcon }} aria-hidden>
              ↩
            </motion.span>
            {p.animateIn ? (
              <motion.div {...anim} style={{ transformOrigin: me ? '100% 100%' : '0% 100%', maxWidth: '100%' }} {...press}>
                {bubble}
              </motion.div>
            ) : (
              // 历史消息不挂入场动画（进入聊天页时少几十个动画实例，切页更快）
              <div style={{ maxWidth: '100%' }} {...press}>
                {bubble}
              </div>
            )}
          </motion.div>
          {reactions.length > 0 && (
            <div className="reactions">
              {reactions.map(([e, ids]) => (
                <motion.button key={e} className={`rx ${ids.includes('me') ? 'mine' : ''}`} initial={{ scale: 0.4 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 600, damping: 18 }} onClick={() => p.onReact?.(msg, e)}>
                  {e}
                  {ids.length > 1 && <small>{ids.length}</small>}
                </motion.button>
              ))}
            </div>
          )}
        </div>
        {p.receipt && <div className="receipt">{p.receipt}</div>}
      </div>
    </div>
  );
});

/** 正在输入/实时生成中的气泡 */
export function LiveBubble({ sender, partial, typing, thinkingText, thinkStartedAt, thinkingDone, showThought }: { sender?: Character; partial: string; typing: boolean; thinkingText: string; thinkStartedAt: number; thinkingDone: boolean; showThought: boolean }) {
  return (
    <div className="msg-row ai">
      <div className="av-col">
        <Avatar src={sender?.avatar} size={44} />
      </div>
      <div className="msg-col">
        <div className="bubble-wrap">
          {showThought && thinkingText && !thinkingDone && <ThoughtBlock live={{ text: thinkingText, startedAt: thinkStartedAt, done: thinkingDone }} />}
          {(partial || typing) && (
            <motion.div initial={{ opacity: 0, scale: 0.7, y: 10 }} animate={{ opacity: 1, scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 480, damping: 30 }} style={{ transformOrigin: '0% 100%' }}>
              <div className="bubble ai live">
                {partial ? (
                  <span className="caret">{partial}</span>
                ) : (
                  <span className="typing">
                    <i />
                    <i />
                    <i />
                  </span>
                )}
                <Tail />
              </div>
            </motion.div>
          )}
        </div>
      </div>
    </div>
  );
}
