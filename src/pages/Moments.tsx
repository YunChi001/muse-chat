import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useMemo, useState } from 'react';
import { db } from '../db';
import { useChat } from '../store/chat';
import { useUI, toast } from '../store/ui';
import type { DiaryEntry, Reminder } from '../types';
import { Avatar, Empty, Sheet, Tap, listItem, listStagger } from '../components/ui';
import { IFeather, IPlus, IMoon, IBack, IChevron, ITrash } from '../components/Icons';
import { writeDiary, writeLetter } from '../engine/memory';
import { formatListTime, uid } from '../lib/util';
import { DEFAULT_CHARACTER_ID } from '../engine/prompt';
import { cancelReminderNotif, scheduleReminder } from '../lib/notify';

type Seg = 'diary' | 'letter' | 'journey';

export function MomentsPage() {
  const [seg, setSeg] = useState<Seg>('diary');
  return (
    <div className="page with-tabbar">
      <div className="page-header">
        <h1>
          {seg === 'journey' ? 'Journey' : seg === 'letter' ? 'Letters' : 'Moments'}
          <small>{seg === 'journey' ? '日程' : seg === 'letter' ? '信' : '日记'}</small>
        </h1>
        <div className="seg">
          {(
            [
              ['diary', '日记'],
              ['letter', '信'],
              ['journey', '日程'],
            ] as [Seg, string][]
          ).map(([k, l]) => (
            <button key={k} className={seg === k ? 'on' : ''} onClick={() => setSeg(k)}>
              {seg === k && <motion.i layoutId="mom-seg" className="seg-pill" transition={{ type: 'spring', stiffness: 500, damping: 36 }} />}
              <span>{l}</span>
            </button>
          ))}
        </div>
      </div>
      <AnimatePresence mode="wait">
        <motion.div key={seg} className="page-body" initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}>
          {seg === 'journey' ? <Journey /> : <Writings kind={seg} />}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

function Writings({ kind }: { kind: 'diary' | 'letter' }) {
  const characters = useChat((s) => s.characters);
  const [list, setList] = useState<DiaryEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<DiaryEntry | null>(null);
  const reload = async () => {
    const all = await db.diaries.orderBy('createdAt').reverse().toArray();
    setList(all.filter((d) => (d.kind ?? 'diary') === kind));
  };
  useEffect(() => {
    void reload();
  }, [kind]);
  const who = characters[DEFAULT_CHARACTER_ID] ?? Object.values(characters)[0];
  const write = async () => {
    if (!who) return;
    setBusy(true);
    toast(kind === 'diary' ? `${who.name} 正在写日记…` : `${who.name} 正在给你写信…`);
    try {
      if (kind === 'diary') await writeDiary(who.id);
      else await writeLetter(who.id);
      await reload();
      toast(kind === 'diary' ? '写好了 ✎' : '你有一封新的信 ✉', 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
    setBusy(false);
  };
  return (
    <>
      <Tap className="btn primary block" disabled={busy} onClick={write} style={{ marginBottom: 14 }}>
        <IFeather style={{ width: 18, height: 18 }} />
        {busy ? '正在写…' : kind === 'diary' ? `让 ${who?.name ?? 'TA'} 写今天的日记` : `让 ${who?.name ?? 'TA'} 给我写封信`}
      </Tap>
      {list.length === 0 ? (
        <Empty kao={kind === 'diary' ? '✎(｡･ω･｡)' : '✉(〃∀〃)'}>{kind === 'diary' ? 'TA 每天会自动写一篇日记，也可以点上面让 TA 现在写' : '还没有信。点上面，TA 会根据你们的回忆写一封信给你'}</Empty>
      ) : (
        <motion.div variants={listStagger} initial="hidden" animate="show">
          {list.map((d) => {
            const c = characters[d.characterId];
            return (
              <motion.div key={d.id} variants={listItem} className={`card moment ${kind === 'letter' ? '' : ''}`} onClick={() => kind === 'letter' && setOpen(d)}>
                <div className="hd">
                  <Avatar src={c?.avatar} size={38} />
                  <div style={{ flex: 1 }}>
                    <b>{kind === 'letter' ? d.title || `${c?.name} 的信` : c?.name}</b>
                    <div className="muted">{formatListTime(d.createdAt)}</div>
                  </div>
                  <Tap
                    className="icon-btn"
                    scale={0.85}
                    onClick={async (e) => {
                      e.stopPropagation();
                      if (await useUI.getState().confirm('删除这篇？', undefined, true)) {
                        await db.diaries.delete(d.id);
                        await reload();
                      }
                    }}
                  >
                    <ITrash style={{ width: 18, height: 18, color: 'var(--muted)' }} />
                  </Tap>
                </div>
                <div className="body" style={kind === 'letter' ? { display: '-webkit-box', WebkitLineClamp: 4, WebkitBoxOrient: 'vertical', overflow: 'hidden' } : undefined}>
                  {d.content}
                </div>
                {d.mood && <div className="mood">心情：{d.mood}</div>}
                {kind === 'letter' && <div className="small" style={{ color: 'var(--accent)', marginTop: 8, letterSpacing: 2 }}>展开阅读 ›</div>}
              </motion.div>
            );
          })}
        </motion.div>
      )}
      <Sheet open={!!open} onClose={() => setOpen(null)}>
        {open && (
          <div className="card letter">
            <div className="to">{open.title}</div>
            <div className="body">{open.content}</div>
            <div className="sign">{characters[open.characterId]?.name}</div>
          </div>
        )}
      </Sheet>
    </>
  );
}

const KINDS: { k: Reminder['kind']; label: string }[] = [
  { k: 'schedule', label: '日程' },
  { k: 'reminder', label: '提醒' },
  { k: 'alarm', label: '闹钟' },
];

function Journey() {
  const characters = useChat((s) => s.characters);
  const [day, setDay] = useState(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  });
  const [kind, setKind] = useState<Reminder['kind']>('reminder');
  const [list, setList] = useState<Reminder[]>([]);
  const [form, setForm] = useState<{ title: string; when: string; kind: Reminder['kind'] } | null>(null);
  const reload = async () => setList(await db.reminders.orderBy('at').toArray());
  useEffect(() => {
    void reload();
    const t = setInterval(() => void reload(), 20000);
    return () => clearInterval(t);
  }, []);
  const d = new Date(day);
  const ofDay = useMemo(() => list.filter((r) => r.at >= day && r.at < day + 86400000), [list, day]);
  const shown = ofDay.filter((r) => r.kind === kind);
  const EN_M = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
  const EN_W = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const pad = (n: number) => String(n).padStart(2, '0');

  const openForm = () => {
    const base = new Date(Math.max(day, Date.now()) + 3600000);
    setForm({ title: '', when: `${base.getFullYear()}-${pad(base.getMonth() + 1)}-${pad(base.getDate())}T${pad(base.getHours())}:00`, kind });
  };

  return (
    <>
      <div className="journey-top">
        <div className="jt">JOURNEY</div>
        <div className="date">
          <Tap className="icon-btn" scale={0.85} onClick={() => setDay((x) => x - 86400000)}>
            <IBack />
          </Tap>
          <span className="script">
            {d.getFullYear()}.{pad(d.getMonth() + 1)}.{pad(d.getDate())}
          </span>
          <Tap className="icon-btn" scale={0.85} onClick={() => setDay((x) => x + 86400000)}>
            <IChevron />
          </Tap>
        </div>
        <div className="slogan">every day, a little closer</div>
        <AnimatePresence mode="wait">
          <motion.div key={day} className="bigday" initial={{ opacity: 0, y: 14, filter: 'blur(4px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}>
            {d.getDate()}
          </motion.div>
        </AnimatePresence>
        <div className="wk">
          {EN_M[d.getMonth()]} · {EN_W[d.getDay()]}
        </div>
      </div>
      <div className="timeline-tabs">
        {KINDS.map((k) => (
          <button key={k.k} className={kind === k.k ? 'on' : ''} onClick={() => setKind(k.k)}>
            {kind === k.k && (
              <motion.span className="knob" layoutId="moon-knob" transition={{ type: 'spring', stiffness: 400, damping: 30 }}>
                <IMoon style={{ width: 16, height: 16 }} />
              </motion.span>
            )}
            {k.label}
          </button>
        ))}
      </div>
      <div className="section-title" style={{ justifyContent: 'space-between' }}>
        <span>
          {KINDS.find((k) => k.k === kind)?.label} · {shown.length}
        </span>
        <Tap className="btn sm" onClick={openForm}>
          <IPlus style={{ width: 14, height: 14 }} />
          添加
        </Tap>
      </div>
      <motion.div className="list" variants={listStagger} initial="hidden" animate="show" key={kind + day}>
        {shown.map((r) => (
          <motion.div key={r.id} variants={listItem} className={`card rem-card ${r.done ? 'done' : ''}`}>
            <span className="acc" />
            <div className="bd" onClick={async () => { await db.reminders.update(r.id, { done: !r.done }); void reload(); }}>
              <b>{r.title}</b>
              <span>
                {d.getFullYear()}-{pad(d.getMonth() + 1)}-{pad(d.getDate())} {pad(new Date(r.at).getHours())}:{pad(new Date(r.at).getMinutes())}
                {r.characterId && ` · ${characters[r.characterId]?.name ?? ''} 帮你定的`}
              </span>
            </div>
            <span className="tag" style={{ alignSelf: 'center' }}>{KINDS.find((k) => k.k === r.kind)?.label}</span>
            <Tap className="icon-btn" scale={0.85} onClick={async () => { await cancelReminderNotif(r); await db.reminders.delete(r.id); void reload(); }}>
              <ITrash style={{ width: 17, height: 17, color: 'var(--muted)' }} />
            </Tap>
          </motion.div>
        ))}
      </motion.div>
      {shown.length === 0 && <Empty kao="☾">这天还没有{KINDS.find((k) => k.k === kind)?.label}。聊天时说“明早 8 点叫我”，TA 也会帮你定</Empty>}
      <Sheet open={!!form} onClose={() => setForm(null)} title="添加">
        {form && (
          <div>
            <div className="field" style={{ padding: '0 0 12px' }}>
              <label>内容</label>
              <input className="input" autoFocus value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="比如：钓鱼" />
            </div>
            <div className="field" style={{ padding: '0 0 12px' }}>
              <label>时间</label>
              <input className="input" type="datetime-local" value={form.when} onChange={(e) => setForm({ ...form, when: e.target.value })} />
            </div>
            <div className="chips" style={{ marginBottom: 14 }}>
              {KINDS.map((k) => (
                <button key={k.k} className={`chip ${form.kind === k.k ? 'on' : ''}`} onClick={() => setForm({ ...form, kind: k.k })}>
                  {k.label}
                </button>
              ))}
            </div>
            <Tap
              className="btn primary block"
              onClick={async () => {
                const at = new Date(form.when).getTime();
                if (!form.title.trim() || !at) return toast('请填写内容和时间', 'error');
                const r: Reminder = { id: uid('rem_'), title: form.title.trim(), at, kind: form.kind, createdAt: Date.now() };
                const notifId = await scheduleReminder(r, '');
                await db.reminders.put({ ...r, notifId });
                setForm(null);
                const dd = new Date(at);
                dd.setHours(0, 0, 0, 0);
                setDay(dd.getTime());
                setKind(r.kind);
                void reload();
                toast('已添加', 'success');
              }}
            >
              保存
            </Tap>
          </div>
        )}
      </Sheet>
    </>
  );
}
