import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { KAOMOJI } from '../lib/kaomoji';
import { ICloudRain, IHand, IImage, IMusic, IPhone, IPlus, ISend, ISmile, IStar, IClose } from './Icons';
import { Tap } from './ui';
import { db } from '../db';
import type { Message, Sticker } from '../types';

export type TrayAction = 'image' | 'music' | 'nudge' | 'call' | 'stickers-manage';

interface Props {
  disabled?: boolean;
  onSend: (text: string) => void;
  onKaomoji: (k: string) => void;
  onSticker: (s: Sticker) => void;
  onAction: (a: TrayAction) => void;
  onTyping: () => void;
  replyTo: Message | null;
  onCancelReply: () => void;
  replyName?: string;
}

export function Composer(p: Props) {
  const [text, setText] = useState('');
  const [panel, setPanel] = useState<'none' | 'tray' | 'kao' | 'stk'>('none');
  const [kaoTab, setKaoTab] = useState(Object.keys(KAOMOJI)[0]);
  const [stickers, setStickers] = useState<Sticker[]>([]);
  const ta = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (panel === 'stk') void db.stickers.orderBy('name').toArray().then(setStickers);
  }, [panel]);

  // 自动增高
  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(120, el.scrollHeight) + 'px';
  }, [text]);

  const send = () => {
    const t = text.trim();
    if (!t) return;
    p.onSend(t);
    setText('');
    ta.current?.focus();
  };

  const toggle = (k: typeof panel) => setPanel((cur) => (cur === k ? 'none' : k));

  return (
    <div className="composer-wrap">
      <AnimatePresence>
        {p.replyTo && (
          <motion.div className="reply-bar" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }}>
            <span>
              回复 {p.replyName}：{p.replyTo.content}
            </span>
            <button onClick={p.onCancelReply} className="icon-btn" style={{ width: 26, height: 26 }}>
              <IClose />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
      <div className="composer">
        <div className="input-pill">
          <Tap className="icon-btn" scale={0.85} onClick={() => toggle('kao')} aria-label="表情">
            {panel === 'kao' ? <ISmile /> : <ICloudRain />}
          </Tap>
          <textarea
            ref={ta}
            rows={1}
            value={text}
            placeholder="Type something..."
            onChange={(e) => {
              setText(e.target.value);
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
        </div>
        <Tap className="plus-btn" scale={0.86} onClick={() => toggle('tray')} aria-label="更多">
          <motion.span animate={{ rotate: panel === 'tray' ? 45 : 0 }} transition={{ type: 'spring', stiffness: 420, damping: 24 }} style={{ display: 'grid' }}>
            <IPlus />
          </motion.span>
        </Tap>
        <Tap className={`send-btn ${text.trim() ? '' : 'idle'}`} scale={0.84} onClick={send} aria-label="发送">
          <AnimatePresence mode="wait" initial={false}>
            <motion.span key={text.trim() ? 's' : 'i'} initial={{ scale: 0.4, opacity: 0, rotate: -30 }} animate={{ scale: 1, opacity: 1, rotate: 0 }} exit={{ scale: 0.4, opacity: 0 }} transition={{ type: 'spring', stiffness: 500, damping: 26 }} style={{ display: 'grid' }}>
              <ISend />
            </motion.span>
          </AnimatePresence>
        </Tap>
      </div>
      <AnimatePresence initial={false}>
        {panel !== 'none' && (
          <motion.div key="panel" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ type: 'spring', stiffness: 380, damping: 38 }} style={{ overflow: 'hidden' }}>
            {panel === 'tray' && (
              <div className="tray">
                {[
                  { k: 'kao', label: '颜文字', icon: <ISmile /> },
                  { k: 'stk', label: '表情包', icon: <IStar /> },
                  { k: 'image', label: '图片', icon: <IImage /> },
                  { k: 'music', label: '一起听', icon: <IMusic /> },
                  { k: 'nudge', label: '拍一拍', icon: <IHand /> },
                  { k: 'call', label: '语音通话', icon: <IPhone /> },
                ].map((b, i) => (
                  <motion.button
                    key={b.k}
                    initial={{ opacity: 0, y: 12, scale: 0.9 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ delay: i * 0.035, type: 'spring', stiffness: 420, damping: 26 }}
                    whileTap={{ scale: 0.88 }}
                    onClick={() => {
                      if (b.k === 'kao' || b.k === 'stk') setPanel(b.k as any);
                      else {
                        setPanel('none');
                        p.onAction(b.k as TrayAction);
                      }
                    }}
                  >
                    <span className="ico">{b.icon}</span>
                    {b.label}
                  </motion.button>
                ))}
              </div>
            )}
            {panel === 'kao' && (
              <div>
                <div className="seg" style={{ marginTop: 10, overflowX: 'auto', maxWidth: '100%' }}>
                  {Object.keys(KAOMOJI).map((k) => (
                    <button key={k} className={kaoTab === k ? 'on' : ''} onClick={() => setKaoTab(k)}>
                      {kaoTab === k && <motion.i layoutId="kao-pill" className="seg-pill" transition={{ type: 'spring', stiffness: 500, damping: 36 }} />}
                      <span>{k}</span>
                    </button>
                  ))}
                </div>
                <div className="kaomoji-grid">
                  {KAOMOJI[kaoTab].map((k) => (
                    <Tap key={k} scale={0.9} onClick={() => p.onKaomoji(k)}>
                      {k}
                    </Tap>
                  ))}
                </div>
              </div>
            )}
            {panel === 'stk' && (
              <div>
                <div className="sticker-grid">
                  {stickers.map((s) => (
                    <Tap key={s.id} scale={0.9} onClick={() => p.onSticker(s)}>
                      <img src={s.image} alt={s.name} />
                    </Tap>
                  ))}
                  <Tap scale={0.9} onClick={() => p.onAction('stickers-manage')} style={{ display: 'grid', placeItems: 'center', color: 'var(--muted)', fontSize: 12 }}>
                    <IPlus style={{ width: 22, height: 22 }} />
                  </Tap>
                </div>
                {!stickers.length && <div className="small muted" style={{ textAlign: 'center', paddingBottom: 8 }}>点 + 导入表情包图片，角色也会学着用哦</div>}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
