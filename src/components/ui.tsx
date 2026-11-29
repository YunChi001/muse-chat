import { AnimatePresence, motion, type HTMLMotionProps } from 'framer-motion';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useUI } from '../store/ui';
import { avatarSrc } from '../lib/avatars';

/** 统一的弹簧参数 */
export const SPRING = { type: 'spring' as const, stiffness: 520, damping: 34, mass: 0.8 };
export const SOFT = { type: 'spring' as const, stiffness: 300, damping: 30 };
export const EASE = [0.22, 1, 0.36, 1] as const;

/** 带按压微交互的按钮 */
export function Tap({ children, className, scale = 0.92, ...rest }: HTMLMotionProps<'button'> & { scale?: number }) {
  return (
    <motion.button whileTap={{ scale }} transition={{ type: 'spring', stiffness: 600, damping: 30 }} className={className} {...rest}>
      {children}
    </motion.button>
  );
}

export function Avatar({ src, size = 44, className = '', onClick, ring }: { src?: string; size?: number; className?: string; onClick?: () => void; ring?: boolean }) {
  return (
    <img
      className={`avatar ${ring ? 'ring' : ''} ${className}`}
      src={avatarSrc(src)}
      width={size}
      height={size}
      style={{ width: size, height: size }}
      alt=""
      draggable={false}
      onClick={onClick}
    />
  );
}

export function Switch({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button className={`switch ${on ? 'on' : ''}`} onClick={() => onChange(!on)} role="switch" aria-checked={on}>
      <motion.span className="knob" animate={{ x: on ? 20 : 0 }} transition={SPRING} />
    </button>
  );
}

export function Slider({ value, min, max, step = 1, onChange }: { value: number; min: number; max: number; step?: number; onChange: (v: number) => void }) {
  const p = ((value - min) / (max - min)) * 100;
  return (
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      style={{ ['--p' as any]: `${p}%` }}
      onChange={(e) => onChange(Number(e.target.value))}
    />
  );
}

/** 注册到返回键栈的弹层 */
function useOverlay(open: boolean, onClose: () => void) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const id = useUI.getState().pushOverlay(() => closeRef.current());
    return () => useUI.getState().removeOverlay(id);
  }, [open]);
}

export function Sheet({ open, onClose, children, title, scriptTitle }: { open: boolean; onClose: () => void; children: ReactNode; title?: string; scriptTitle?: string }) {
  useOverlay(open, onClose);
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.22 }} onClick={onClose} />
          <motion.div
            className="sheet"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 380, damping: 38 }}
            drag="y"
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.6 }}
            onDragEnd={(_, info) => {
              if (info.offset.y > 110 || info.velocity.y > 600) onClose();
            }}
          >
            <div className="grip" />
            {scriptTitle && <h3 className="script">{scriptTitle}</h3>}
            {scriptTitle && <div className="divider" />}
            {title && <h3>{title}</h3>}
            {children}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

export function Drawer({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  useOverlay(open, onClose);
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div
            className="drawer"
            initial={{ x: '-100%' }}
            animate={{ x: 0 }}
            exit={{ x: '-100%' }}
            transition={{ type: 'spring', stiffness: 360, damping: 38 }}
            drag="x"
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={{ left: 0.5, right: 0 }}
            onDragEnd={(_, info) => {
              if (info.offset.x < -90 || info.velocity.x < -500) onClose();
            }}
          >
            {children}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

export function DialogHost() {
  const dialog = useUI((s) => s.dialog);
  const [val, setVal] = useState('');
  useEffect(() => setVal(dialog?.input?.value ?? ''), [dialog?.id]);
  const close = (v: string | boolean | null) => {
    dialog?.resolve(v);
    useUI.setState({ dialog: null });
  };
  return (
    <AnimatePresence>
      {dialog && (
        <>
          <motion.div key="s" className="scrim top" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => close(dialog.input ? null : false)} />
          <motion.div
            key={dialog.id}
            className="dialog"
            initial={{ opacity: 0, scale: 0.9, x: '-50%', y: '-46%' }}
            animate={{ opacity: 1, scale: 1, x: '-50%', y: '-50%' }}
            exit={{ opacity: 0, scale: 0.94, x: '-50%', y: '-50%' }}
            transition={SPRING}
          >
            <h3>{dialog.title}</h3>
            {dialog.message && <p>{dialog.message}</p>}
            {dialog.input &&
              (dialog.input.multiline ? (
                <textarea className="textarea" autoFocus value={val} placeholder={dialog.input.placeholder} onChange={(e) => setVal(e.target.value)} />
              ) : (
                <input className="input" autoFocus value={val} placeholder={dialog.input.placeholder} onChange={(e) => setVal(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && close(val)} />
              ))}
            <div className="actions">
              <Tap className="btn sm" onClick={() => close(dialog.input ? null : false)}>
                取消
              </Tap>
              <Tap className={`btn sm ${dialog.danger ? 'danger' : 'primary'}`} onClick={() => close(dialog.input ? val : true)}>
                {dialog.confirmText ?? '确定'}
              </Tap>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

export function Toasts() {
  const toasts = useUI((s) => s.toasts);
  return (
    <div className="toasts">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div key={t.id} className={`toast ${t.kind}`} initial={{ opacity: 0, y: -16, scale: 0.95 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -10 }} transition={SPRING}>
            {t.text}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

export function Empty({ kao = '(｡•ᴗ-)✧', children }: { kao?: string; children: ReactNode }) {
  return (
    <div className="empty">
      <span className="kao">{kao}</span>
      {children}
    </div>
  );
}

/** 每次挂载时用 stagger 淡入的列表容器 */
export const listStagger = {
  hidden: {},
  show: { transition: { staggerChildren: 0.045 } },
};
export const listItem = {
  hidden: { opacity: 0, y: 14 },
  show: { opacity: 1, y: 0, transition: { duration: 0.42, ease: EASE } },
};
