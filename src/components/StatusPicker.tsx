import type { UserStatus } from '../types';
import { EXPIRY_OPTIONS, STATUS_PRESETS, expiryAt, effectiveStatus } from '../lib/status';

/** 状态选择：预设 + 自定义（emoji + 文字）+ 过期时间 */
export function StatusPicker({ value, onChange }: { value?: UserStatus; onChange: (s: UserStatus | undefined) => void }) {
  const cur = effectiveStatus(value);
  const isCustom = cur?.kind === 'custom';
  return (
    <div className="status-picker">
      <div className="chips">
        {STATUS_PRESETS.map((p) => (
          <button key={p.kind} className={`chip ${cur?.kind === p.kind ? 'on' : ''}`} onClick={() => onChange(p.kind === 'online' ? { kind: 'online' } : { kind: p.kind, emoji: p.emoji, text: p.text, until: cur?.until })}>
            {p.emoji} {p.text}
          </button>
        ))}
        <button className={`chip ${isCustom ? 'on' : ''}`} onClick={() => onChange({ kind: 'custom', emoji: cur?.emoji || '✨', text: cur?.text || '', until: cur?.until })}>
          ✎ 自定义
        </button>
      </div>
      {isCustom && (
        <div className="status-custom">
          <input className="input" style={{ width: 64, textAlign: 'center' }} value={cur?.emoji ?? ''} maxLength={4} onChange={(e) => onChange({ ...cur!, emoji: e.target.value })} aria-label="状态 emoji" />
          <input className="input" value={cur?.text ?? ''} maxLength={20} placeholder="比如：在图书馆 / 赶 DDL" onChange={(e) => onChange({ ...cur!, text: e.target.value })} />
        </div>
      )}
      {cur && cur.kind !== 'online' && (
        <div className="chips" style={{ marginTop: 8 }}>
          {EXPIRY_OPTIONS.map(([l, m]) => (
            <button key={l} className="chip" onClick={() => onChange({ ...cur, until: expiryAt(m) })}>
              {l}
            </button>
          ))}
          {cur.until && <span className="small muted" style={{ alignSelf: 'center' }}>到 {new Date(cur.until).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} 自动恢复</span>}
        </div>
      )}
    </div>
  );
}
