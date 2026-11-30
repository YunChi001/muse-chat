/**
 * 长按消息菜单（v1.3，Telegram 式）：背景模糊变暗，被按住的气泡放大浮起，上方一排表情回应，下方操作列表。
 * 只有一层 backdrop-filter，且只在菜单打开时存在。
 */
import { AnimatePresence, motion } from 'framer-motion';
import { useEffect } from 'react';
import type { Message } from '../types';
import { useUI } from '../store/ui';

export const QUICK_REACTIONS = ['❤️', '😂', '👍', '😮', '😢', '🙏', '🥰', '🔥'];

export interface MenuItem {
  icon: string;
  label: string;
  danger?: boolean;
  act: () => void;
}

export function MsgMenu({ msg, rect, items, onReact, onClose, preview }: { msg: Message | null; rect?: DOMRect; items: MenuItem[]; onReact: (e: string) => void; onClose: () => void; preview: React.ReactNode }) {
  useEffect(() => {
    if (!msg) return;
    const id = useUI.getState().pushOverlay(onClose);
    return () => useUI.getState().removeOverlay(id);
  }, [msg?.id]);
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 400;
  const me = msg?.senderId === 'me';
  // 定位：气泡原位置；放不下菜单就整体上移
  const menuH = 52 + items.length * 46;
  const top0 = rect ? rect.top : vh / 3;
  const h = rect ? Math.min(rect.height, vh * 0.4) : 60;
  const top = Math.max(64, Math.min(top0, vh - menuH - h - 40));
  const side = me ? { right: Math.max(12, vw - (rect?.right ?? vw - 12)) } : { left: Math.max(12, rect?.left ?? 12) };
  return (
    <AnimatePresence>
      {msg && (
        <motion.div key="mm" className="mm-root" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }} onClick={onClose}>
          <div className="mm-backdrop" />
          <motion.div
            className="mm-stack"
            style={{ top, ...side, alignItems: me ? 'flex-end' : 'flex-start' }}
            initial={{ scale: 0.92, y: 6 }}
            animate={{ scale: 1, y: 0 }}
            exit={{ scale: 0.96, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 520, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
          >
            <motion.div className="mm-reacts" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.04, type: 'spring', stiffness: 500, damping: 30 }}>
              {QUICK_REACTIONS.map((e, i) => (
                <motion.button key={e} initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.03 * i, type: 'spring', stiffness: 700, damping: 20 }} whileTap={{ scale: 1.4 }} onClick={() => onReact(e)}>
                  {e}
                </motion.button>
              ))}
            </motion.div>
            <motion.div className="mm-preview" initial={{ scale: 1 }} animate={{ scale: 1.04 }} transition={{ type: 'spring', stiffness: 400, damping: 24 }} style={{ transformOrigin: me ? '100% 50%' : '0% 50%', maxHeight: '40vh' }}>
              {preview}
            </motion.div>
            <motion.div className="mm-list" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.05, type: 'spring', stiffness: 520, damping: 34 }} style={{ transformOrigin: me ? '100% 0%' : '0% 0%' }}>
              {items.map((it) => (
                <button
                  key={it.label}
                  className={it.danger ? 'danger' : ''}
                  onClick={() => {
                    onClose();
                    it.act();
                  }}
                >
                  <span>{it.label}</span>
                  <i>{it.icon}</i>
                </button>
              ))}
            </motion.div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
