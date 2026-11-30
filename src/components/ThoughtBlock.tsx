import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import type { Thought } from '../types';
import { fmtThinkDur, thoughtLines } from '../lib/format';
import { ISpark } from './Icons';
import { Sheet } from './ui';
import { useSettings } from '../store/settings';
import { ToolLog } from './ToolStatus';

const Chevron = ({ open }: { open: boolean }) => (
  <motion.svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" animate={{ rotate: open ? 180 : 0 }} transition={{ type: 'spring', stiffness: 400, damping: 28 }}>
    <path d="M6 9l6 6 6-6" />
  </motion.svg>
);

/** ✦⁺₊ 图标 */
export const Sparkle = ({ live }: { live?: boolean }) => (
  <span className={`sp ${live ? 'twinkle' : ''}`}>
    <ISpark />
    <sup>⁺₊</sup>
  </span>
);

interface Props {
  thought?: Thought;
  live?: { text: string; startedAt: number; done: boolean };
}

/**
 * 可折叠思考块。折叠态是一枚白色药丸 “✦⁺₊Thinking 2.8s ⌄”，展开后药丸“长成”一张卡片（layout 动画），
 * 内心独白逐行排列；长按打开底部 “thinking” 面板查看全文（参考 93191）。
 */
const EN_NUM = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
export const toolsWord = (n: number) => `${EN_NUM[n] ?? n} tool${n === 1 ? '' : 's'}`;

/** ↯ 闪电小标（参考 93198 “↯ 思考 3 轮”） */
const Bolt = () => (
  <svg className="bolt" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M9.6 1.8 4.2 9h3.6l-1.4 5.2L11.8 7H8.2l1.4-5.2Z" />
  </svg>
);

export function ThoughtBlock({ thought, live }: Props) {
  const style = useSettings((st) => st.thoughtStyle);
  const [open, setOpen] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [now, setNow] = useState(Date.now());
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressed = useRef(false);

  useEffect(() => {
    if (!live || live.done) return;
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, [live, live?.done]);

  const text = thought?.text ?? live?.text ?? '';
  const ms = thought ? thought.ms : Math.max(0, now - (live?.startedAt ?? now));
  const label = live && !thought ? 'Thinking' : thought?.source === 'reasoning' ? 'Thinking' : 'Conducted';
  const lines = thoughtLines(text);
  const steps = thought?.steps ?? [];
  const isLive = !!live && !live.done;
  const tools = thought?.tools ?? [];
  const rounds = thought?.rounds ?? 1;
  const meta = style === 'meta';

  const onDown = () => {
    longPressed.current = false;
    pressTimer.current = setTimeout(() => {
      longPressed.current = true;
      if (text || tools.length) setSheet(true);
    }, 480);
  };
  const onUp = () => {
    if (pressTimer.current) clearTimeout(pressTimer.current);
  };
  const onClick = () => {
    if (longPressed.current) return;
    if (text || steps.length || tools.length) setOpen((o) => !o);
  };

  const metaPill = (
    <>
      <Bolt />
      {isLive ? (
        <span>思考中 {fmtThinkDur(ms)}</span>
      ) : rounds > 1 || tools.length ? (
        <>
          <span>思考 {rounds} 轮</span>
          {tools.length > 0 && (
            <span className="tl-n">
              {tools.length}
              <i>✿</i>
            </span>
          )}
        </>
      ) : (
        <span>已思考</span>
      )}
    </>
  );

  const pill = meta && !open ? metaPill : (
    <>
      <Sparkle live={isLive} />
      <span>{label}</span>
      <span style={{ marginLeft: 6 }}>{fmtThinkDur(ms)}</span>
      {(text || steps.length > 0 || tools.length > 0) && (
        <span className="cv">
          <Chevron open={open} />
        </span>
      )}
    </>
  );

  return (
    <div className="thought">
      <motion.div
        layout
        transition={{ layout: { type: 'spring', stiffness: 420, damping: 36 } }}
        className={open ? 'thought-card' : meta ? 'thought-pill thought-meta' : 'thought-pill'}
        style={{ borderRadius: open ? 26 : meta ? 12 : 24 }}
        onPointerDown={onDown}
        onPointerUp={onUp}
        onPointerLeave={onUp}
        onClick={onClick}
        whileTap={{ scale: 0.97 }}
      >
        {open ? (
          <>
            <motion.div layout="position" className="thought-pill">
              {pill}
            </motion.div>
            <AnimatePresence>
              <motion.div
                className="thought-lines"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.32, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
              >
                {steps.map((s, i) => (
                  <div className="step" key={'s' + i}>
                    <span>{s.icon}</span>
                    <b>{s.label}</b>
                  </div>
                ))}
                {lines.map((l, i) => (
                  <motion.p key={i} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 + Math.min(i, 12) * 0.03, duration: 0.3 }}>
                    {l}
                  </motion.p>
                ))}
                {isLive && <span className="caret" />}
                {tools.length > 0 && (
                  <button
                    className="tools-link"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSheet(true);
                    }}
                  >
                    tools · {toolsWord(tools.length)} ›
                  </button>
                )}
              </motion.div>
            </AnimatePresence>
          </>
        ) : (
          <motion.span layout="position" style={{ display: 'inline-flex', alignItems: 'center' }}>
            {pill}
          </motion.span>
        )}
      </motion.div>
      <AnimatePresence initial={false}>
        {!meta && !open && tools.length > 0 && (
          <motion.div className="thought-sub" initial={{ opacity: 0, y: -3 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
            <i>✿</i>
            {toolsWord(tools.length)}
          </motion.div>
        )}
      </AnimatePresence>
      <Sheet open={sheet} onClose={() => setSheet(false)} scriptTitle="thinking">
        <div className="thought-lines" style={{ padding: '0 2px 10px', maxHeight: '60vh' }}>
          <div className="small muted" style={{ marginBottom: 8, letterSpacing: 2 }}>
            {label} · {fmtThinkDur(ms)}
          </div>
          {steps.map((s, i) => (
            <div className="step" key={'s' + i}>
              <span>{s.icon}</span>
              <b>{s.label}</b>
            </div>
          ))}
          {lines.map((l, i) => (
            <p key={i}>{l}</p>
          ))}
          {tools.length > 0 && <ToolLog calls={tools} />}
        </div>
      </Sheet>
    </div>
  );
}
