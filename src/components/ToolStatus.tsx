import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import type { ToolCall } from '../types';

/**
 * 工具调用状态条（参考 93197）：深色玻璃圆角条 “● 调用工具中 · 查岗、看位置”。
 * 工具结束后再停留一小会儿并切到 “✓ 已调用”，避免一闪而过。
 */
export function ToolStatus({ tool }: { tool?: { active: boolean; labels: string[] } | null }) {
  const [shown, setShown] = useState<{ active: boolean; labels: string[] } | null>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    if (tool?.active) {
      setShown({ active: true, labels: tool.labels });
    } else if (tool && !tool.active) {
      setShown((cur) => (cur ? { active: false, labels: tool.labels } : cur));
      hideTimer.current = setTimeout(() => setShown(null), 1100);
    } else {
      hideTimer.current = setTimeout(() => setShown(null), 500);
    }
    return () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
    };
  }, [tool?.active, tool?.labels.join('、')]);

  return (
    <AnimatePresence>
      {shown && (
        <motion.div
          className="tool-status-row"
          initial={{ opacity: 0, y: 10, scale: 0.96, filter: 'blur(4px)' }}
          animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
          exit={{ opacity: 0, y: -6, scale: 0.97, filter: 'blur(3px)' }}
          transition={{ type: 'spring', stiffness: 380, damping: 30 }}
        >
          <div className={`tool-status ${shown.active ? 'on' : 'done'}`} role="status" aria-live="polite">
            <span className="dot" />
            <AnimatePresence mode="wait" initial={false}>
              <motion.span key={shown.active ? 'a' : 'd'} className="ts-text" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.18 }}>
                {shown.active ? '调用工具中' : '已调用'}
                <em> · </em>
                {shown.labels.join('、')}
              </motion.span>
            </AnimatePresence>
            {shown.active && <span className="sweep" />}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

const fmtClock = (t: number) => {
  const d = new Date(t);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
};

/** 工具调用日志（参考 93196 的 tools 面板）：【工具调用】【工具调用参数】【工具调用结果】 */
export function ToolLog({ calls, showTime }: { calls: ToolCall[]; showTime?: boolean }) {
  return (
    <div className="tool-log">
      {calls.map((c, i) => (
        <motion.div className="tl-item" key={c.at + c.name + i} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 10) * 0.035, duration: 0.28 }}>
          {showTime && <div className="tl-time">{fmtClock(c.at)} · {c.label}</div>}
          <p>
            <b>【工具调用】</b>
            {c.name}
          </p>
          <p>
            <b>【工具调用参数】</b>
            {c.args}
          </p>
          <p className={c.ok && !/^False/.test(c.result) ? '' : 'bad'}>
            <b>【工具调用结果】</b>
            {c.result}
          </p>
        </motion.div>
      ))}
    </div>
  );
}
