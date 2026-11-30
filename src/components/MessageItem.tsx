import { motion } from 'framer-motion';
import { memo, useRef } from 'react';
import type { Character, Message } from '../types';
import { Avatar } from './ui';
import { ThoughtBlock } from './ThoughtBlock';
import { MusicCard } from './Music';
import { periodTime } from '../lib/format';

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
  onMenu: (m: Message) => void;
  onAvatar?: (m: Message) => void;
  onRetry?: () => void;
  highlight?: string;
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

  const startPress = () => {
    timer.current = setTimeout(() => p.onMenu(msg), 450);
  };
  const endPress = () => {
    if (timer.current) clearTimeout(timer.current);
  };

  let bubble: React.ReactNode;
  if (msg.type === 'music' && msg.music) {
    bubble = <MusicCard music={msg.music} />;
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
      <div className={`bubble ${me ? 'me' : 'ai'} ${msg.type === 'sticker' ? 'sticker' : ''}`}>
        <span>
          {msg.quote && <span className="quote">「{msg.quote.name}」{msg.quote.text}</span>}
          {highlightText(msg.content, p.highlight)}
        </span>
        {p.tail && <Tail />}
      </div>
    );
  }

  const anim = p.animateIn ? enter(me) : {};
  return (
    <div className={`msg-row ${me ? 'me' : 'ai'}${p.showAvatar && p.showTime ? ' with-tm' : ''}`} data-mid={msg.id}>
      <div className="av-col">
        {p.showAvatar ? (
          <>
            <Avatar src={me ? p.userAvatar : p.sender?.avatar} size={44} onClick={() => p.onAvatar?.(msg)} />
            {p.showTime && <span className="tm">{periodTime(msg.createdAt)}</span>}
          </>
        ) : null}
      </div>
      <div className="msg-col">
        {p.showName && !me && <div className="sender-name">{p.sender?.name}</div>}
        <div className="bubble-wrap">
          {msg.thought && <ThoughtBlock thought={msg.thought} />}
          <motion.div
            {...anim}
            style={{ transformOrigin: me ? '100% 100%' : '0% 100%', maxWidth: '100%' }}
            onPointerDown={startPress}
            onPointerUp={endPress}
            onPointerLeave={endPress}
            onPointerCancel={endPress}
            onContextMenu={(e) => {
              e.preventDefault();
              p.onMenu(msg);
            }}
          >
            {bubble}
          </motion.div>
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
