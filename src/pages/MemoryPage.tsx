import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useChat } from '../store/chat';
import { useUI, toast } from '../store/ui';
import type { MemoryItem } from '../types';
import { listMemories, deleteMemory, saveMemory } from '../engine/memory';
import { IBack, IList, ISpark, IPlus } from '../components/Icons';
import { Sheet, Tap } from '../components/ui';
import { uid } from '../lib/util';

/* ---------------- 记忆星河（参考视频 93193） ---------------- */

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967295;
}

export function importance(m: MemoryItem): number {
  if (m.kind === 'summary') return 9;
  let v = 5 + Math.min(2, m.content.length / 30);
  if (/喜欢|讨厌|生日|纪念|害怕|爱|梦想|家人|分手|第一次|最/.test(m.content)) v += 2;
  return Math.max(1, Math.min(10, Math.round(v)));
}

function tagOf(m: MemoryItem) {
  return m.kind === 'summary' ? '摘要记忆' : '碎片记忆';
}

interface Star {
  x: number;
  y: number;
  z: number;
  s: number;
  c: string;
  tw: number;
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function Galaxy({ memories, selected, onSelect }: { memories: MemoryItem[]; selected: MemoryItem | null; onSelect: (m: MemoryItem | null) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const state = useRef({
    yaw: 0.3,
    pitch: 0.42,
    zoom: 0.62,
    tx: 0,
    ty: 0,
    tz: 0,
    anim: null as null | { from: number[]; to: number[]; t0: number; dur: number },
    dragging: false,
    lastX: 0,
    lastY: 0,
    moved: 0,
    t0: performance.now(),
    selectedId: '' as string,
    labelAlpha: 0,
  });
  const memsRef = useRef(memories);
  memsRef.current = memories;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  const stars = useMemo<Star[]>(() => {
    const out: Star[] = [];
    const N = 4200;
    for (let i = 0; i < N; i++) {
      const arm = i % 2;
      const r = Math.pow(Math.random(), 0.55) * 1.9 + 0.32;
      const a = Math.random() * Math.PI * 2 + arm * 0.2 + r * 0.6;
      const jitter = (Math.random() - 0.5) * 0.18 * r;
      const roll = Math.random();
      const c = roll < 0.04 ? '255,158,199' : roll < 0.07 ? '159,232,255' : roll < 0.09 ? '255,217,138' : '255,255,255';
      out.push({ x: Math.cos(a) * (r + jitter), y: (Math.random() - 0.5) * 0.08 * (2.2 - r), z: Math.sin(a) * (r + jitter) * 0.92, s: Math.random() * 1.3 + 0.3, c, tw: Math.random() * Math.PI * 2 });
    }
    // 远处背景星
    for (let i = 0; i < 500; i++) {
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(Math.random() * 2 - 1);
      const R = 7 + Math.random() * 3;
      out.push({ x: R * Math.sin(ph) * Math.cos(th), y: R * Math.cos(ph), z: R * Math.sin(ph) * Math.sin(th), s: Math.random() * 0.9 + 0.2, c: '255,255,255', tw: Math.random() * 6 });
    }
    return out;
  }, []);

  const memPos = (m: MemoryItem) => {
    const list = memsRef.current;
    const i = Math.max(0, list.findIndex((x) => x.id === m.id));
    const r = 0.8 + ((i * 0.37 + hash(m.id) * 0.5) % 1) * 1.0;
    const a = i * 2.39996 + hash(m.id + 'b') * 0.6; // 黄金角，均匀铺开
    return { x: Math.cos(a) * r, y: (hash(m.id + 'c') - 0.5) * 0.35, z: Math.sin(a) * r * 0.92 };
  };

  // 选中/取消选中：相机平移+推近（ease-in-out 约 1.2s）
  useEffect(() => {
    const st = state.current;
    const from = [st.tx, st.ty, st.tz, st.zoom];
    let to: number[];
    if (selected) {
      const p = memPos(selected);
      to = [p.x * 0.85, p.y, p.z * 0.85, 1.55];
    } else to = [0, 0, 0, st.selectedId ? 1 : st.zoom];
    st.selectedId = selected?.id ?? '';
    st.anim = { from, to, t0: performance.now(), dur: selected ? 1250 : 1000 };
  }, [selected?.id]);

  useEffect(() => {
    const c = ref.current!;
    const ctx = c.getContext('2d')!;
    let raf = 0;
    const st = state.current;
    // 开场：缓慢推近（参考 2.0s 处的 dolly-in）
    st.anim = { from: [0, 0, 0, 0.62], to: [0, 0, 0, 1], t0: performance.now() + 300, dur: 1700 };

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      c.width = c.clientWidth * dpr;
      c.height = c.clientHeight * dpr;
    };
    resize();
    window.addEventListener('resize', resize);

    const project = (x: number, y: number, z: number, W: number, H: number) => {
      x -= st.tx;
      y -= st.ty;
      z -= st.tz;
      const cy = Math.cos(st.yaw), sy = Math.sin(st.yaw);
      let X = x * cy - z * sy;
      let Z = x * sy + z * cy;
      const cp = Math.cos(st.pitch), sp = Math.sin(st.pitch);
      const Y = y * cp - Z * sp;
      Z = y * sp + Z * cp;
      const dist = 3.1 / st.zoom;
      const zz = Z + dist;
      if (zz <= 0.1) return null;
      const f = Math.min(W, H) * 1.05;
      return { x: W / 2 + (X * f) / zz, y: H * 0.42 + (Y * f) / zz, k: f / zz, z: zz };
    };

    const draw = (now: number) => {
      // 退场动画/隐藏时尺寸可能为 0：跳过本帧，避免 NaN 渐变崩溃
      if (!c.clientWidth || !c.clientHeight) {
        raf = requestAnimationFrame(draw);
        return;
      }
      if (!c.width || Math.abs(c.width - c.clientWidth * Math.min(2, window.devicePixelRatio || 1)) > 2) resize();
      const W = c.width, H = c.height;
      const dpr = W / c.clientWidth;
      if (st.anim) {
        const t = Math.min(1, Math.max(0, (now - st.anim.t0) / st.anim.dur));
        const e = ease(t);
        st.tx = st.anim.from[0] + (st.anim.to[0] - st.anim.from[0]) * e;
        st.ty = st.anim.from[1] + (st.anim.to[1] - st.anim.from[1]) * e;
        st.tz = st.anim.from[2] + (st.anim.to[2] - st.anim.from[2]) * e;
        st.zoom = st.anim.from[3] + (st.anim.to[3] - st.anim.from[3]) * e;
        if (t >= 1) st.anim = null;
      }
      if (!st.dragging) st.yaw += 0.0011; // 缓慢自转
      const sinceStart = now - st.t0;
      st.labelAlpha += ((sinceStart > 2200 ? 1 : 0) - st.labelAlpha) * 0.05;

      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'lighter';

      // 星尘
      for (const s of stars) {
        const p = project(s.x, s.y, s.z, W, H);
        if (!p) continue;
        const tw = 0.65 + 0.35 * Math.sin(now * 0.002 + s.tw);
        const r = Math.max(0.6, s.s * p.k * 0.0032) * (dpr / 2 + 0.5);
        const a = Math.min(1, (0.45 + s.s * 0.45) * tw * Math.min(1, 6 / p.z));
        ctx.fillStyle = `rgba(${s.c},${a})`;
        ctx.fillRect(p.x - r / 2, p.y - r / 2, r, r);
      }

      // 中心行星 + 光环
      const pc = project(0, 0, 0, W, H);
      if (pc) {
        const R = pc.k * 0.42;
        const glow = ctx.createRadialGradient(pc.x, pc.y, R * 0.3, pc.x, pc.y, R * 3.2);
        glow.addColorStop(0, 'rgba(235,228,255,0.6)');
        glow.addColorStop(1, 'rgba(235,228,255,0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(pc.x, pc.y, R * 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
        // 背后半圈光环
        const ringRy = Math.abs(Math.sin(st.pitch));
        const drawRings = (front: boolean) => {
          for (let i = 0; i < 4; i++) {
            const rr = R * (1.35 + i * 0.13);
            ctx.strokeStyle = `rgba(230,225,245,${0.5 - i * 0.09})`;
            ctx.lineWidth = (1.6 - i * 0.25) * dpr;
            ctx.beginPath();
            ctx.ellipse(pc.x, pc.y, rr, rr * ringRy, -0.18, front ? 0 : Math.PI, front ? Math.PI : Math.PI * 2);
            ctx.stroke();
          }
        };
        drawRings(false);
        const body = ctx.createRadialGradient(pc.x - R * 0.35, pc.y - R * 0.35, R * 0.1, pc.x, pc.y, R);
        body.addColorStop(0, '#ffffff');
        body.addColorStop(0.55, '#e7e2f2');
        body.addColorStop(1, '#a9a2bf');
        ctx.fillStyle = body;
        ctx.beginPath();
        ctx.arc(pc.x, pc.y, R, 0, Math.PI * 2);
        ctx.fill();
        drawRings(true);
        ctx.globalCompositeOperation = 'lighter';
      }

      // 记忆星 + 星座连线
      const mems = memsRef.current;
      const pts = mems.map((m) => ({ m, p: (() => { const q = memPos(m); return project(q.x, q.y, q.z, W, H); })() }));
      const hub = pts.find((x) => x.m.kind === 'summary') ?? pts[0];
      if (hub?.p) {
        ctx.strokeStyle = `rgba(255,255,255,${0.16 * st.labelAlpha})`;
        ctx.lineWidth = 0.8 * dpr;
        for (const q of pts) {
          if (!q.p || q === hub) continue;
          ctx.beginPath();
          ctx.moveTo(hub.p.x, hub.p.y);
          ctx.lineTo(q.p.x, q.p.y);
          ctx.stroke();
        }
      }
      ctx.textBaseline = 'top';
      const labelIds = new Set(
        [...pts]
          .filter((q) => q.p)
          .sort((a, b) => importance(b.m) - importance(a.m) || b.m.createdAt - a.m.createdAt)
          .filter((q, i, arr) => arr.slice(0, i).every((o) => Math.hypot(o.p!.x - q.p!.x, o.p!.y - q.p!.y) > 120 * dpr))
          .slice(0, 4)
          .map((q) => q.m.id),
      );
      for (const q of pts) {
        if (!q.p) continue;
        const isSel = q.m.id === st.selectedId;
        const imp = importance(q.m);
        const pulse = 0.75 + 0.25 * Math.sin(now * 0.003 + hash(q.m.id) * 6);
        const R = (2 + imp * 0.35) * dpr * (isSel ? 1.6 : 1);
        const g = ctx.createRadialGradient(q.p.x, q.p.y, 0, q.p.x, q.p.y, R * 6);
        g.addColorStop(0, `rgba(255,236,200,${0.95 * pulse})`);
        g.addColorStop(0.15, `rgba(255,220,170,${0.5 * pulse})`);
        g.addColorStop(1, 'rgba(255,220,170,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(q.p.x, q.p.y, R * 6, 0, Math.PI * 2);
        ctx.fill();
        if (isSel) {
          // 十字星芒
          ctx.strokeStyle = `rgba(255,240,215,${0.6 * pulse})`;
          ctx.lineWidth = 1 * dpr;
          ctx.beginPath();
          ctx.moveTo(q.p.x - R * 9, q.p.y);
          ctx.lineTo(q.p.x + R * 9, q.p.y);
          ctx.moveTo(q.p.x, q.p.y - R * 9);
          ctx.lineTo(q.p.x, q.p.y + R * 9);
          ctx.stroke();
        }
        // 标签（只给最重要的几颗星和选中的星显示，避免重叠）
        const showLabel = isSel || (!st.selectedId && labelIds.has(q.m.id));
        const la = showLabel ? st.labelAlpha : 0;
        if (la > 0.02) {
          ctx.globalCompositeOperation = 'source-over';
          const lx = q.p.x + 10 * dpr, ly = q.p.y - 30 * dpr;
          ctx.fillStyle = `rgba(240,240,240,${0.9 * la})`;
          ctx.font = `${11 * dpr}px "Noto Sans CJK SC", sans-serif`;
          ctx.fillText(q.m.content.slice(0, 8) + (q.m.content.length > 8 ? '…' : ''), lx, ly);
          ctx.font = `italic ${8 * dpr}px "Cormorant Garamond", serif`;
          ctx.fillStyle = `rgba(180,180,180,${0.8 * la})`;
          const d = new Date(q.m.createdAt);
          ctx.fillText(`${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`, lx, ly + 13 * dpr);
          ctx.fillStyle = `rgba(246,170,190,${0.9 * la})`;
          ctx.font = `${8 * dpr}px "Noto Sans CJK SC", sans-serif`;
          ctx.fillText(tagOf(q.m), lx, ly + 23 * dpr);
          ctx.fillStyle = `rgba(200,200,200,${0.6 * la})`;
          ctx.fillText(`重要度 ${imp}`, lx, ly + 33 * dpr);
          ctx.strokeStyle = `rgba(246,170,190,${0.6 * la})`;
          ctx.beginPath();
          ctx.moveTo(lx, ly + 44 * dpr);
          ctx.lineTo(lx + 44 * dpr, ly + 44 * dpr);
          ctx.stroke();
          ctx.globalCompositeOperation = 'lighter';
        }
      }
      ctx.globalCompositeOperation = 'source-over';
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);

    // 交互：拖动旋转、捏合/滚轮缩放、点击选星
    const pointers = new Map<number, { x: number; y: number }>();
    let pinch0 = 0;
    let zoom0 = 1;
    const down = (e: PointerEvent) => {
      c.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      st.dragging = true;
      st.moved = 0;
      st.lastX = e.clientX;
      st.lastY = e.clientY;
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch0 = Math.hypot(a.x - b.x, a.y - b.y);
        zoom0 = st.zoom;
      }
    };
    const move = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        st.zoom = Math.min(3, Math.max(0.45, zoom0 * (d / pinch0)));
        st.moved += 10;
        return;
      }
      const dx = e.clientX - st.lastX, dy = e.clientY - st.lastY;
      st.moved += Math.abs(dx) + Math.abs(dy);
      st.yaw += dx * 0.006;
      st.pitch = Math.min(1.45, Math.max(0.08, st.pitch + dy * 0.004));
      st.lastX = e.clientX;
      st.lastY = e.clientY;
    };
    const up = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size) return;
      st.dragging = false;
      if (st.moved < 8) {
        const rect = c.getBoundingClientRect();
        const dpr = c.width / rect.width;
        const mx = (e.clientX - rect.left) * dpr, my = (e.clientY - rect.top) * dpr;
        let best: MemoryItem | null = null;
        let bd = 34 * dpr;
        for (const m of memsRef.current) {
          const q = memPos(m);
          const p = project(q.x, q.y, q.z, c.width, c.height);
          if (!p) continue;
          const d = Math.hypot(p.x - mx, p.y - my);
          if (d < bd) {
            bd = d;
            best = m;
          }
        }
        onSelectRef.current(best);
      }
    };
    const wheel = (e: WheelEvent) => {
      st.zoom = Math.min(3, Math.max(0.45, st.zoom * (e.deltaY > 0 ? 0.92 : 1.08)));
    };
    c.addEventListener('pointerdown', down);
    c.addEventListener('pointermove', move);
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', wheel, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      c.removeEventListener('pointerdown', down);
      c.removeEventListener('pointermove', move);
      c.removeEventListener('pointerup', up);
      c.removeEventListener('pointercancel', up);
      c.removeEventListener('wheel', wheel);
    };
  }, [stars]);

  return <canvas ref={ref} />;
}

export function MemoryPage({ characterId }: { characterId: string }) {
  const ch = useChat((s) => s.characters[characterId]);
  const [mems, setMems] = useState<MemoryItem[]>([]);
  const [sel, setSel] = useState<MemoryItem | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const reload = async () => setMems(await listMemories(characterId));
  useEffect(() => {
    void reload();
  }, [characterId]);

  const edit = async (m?: MemoryItem) => {
    const text = await useUI.getState().prompt(m ? '编辑记忆' : '添加一条记忆', { value: m?.content ?? '', multiline: true, placeholder: '比如：TA 不吃香菜' });
    if (text === null || !text.trim()) return;
    await saveMemory(m ? { ...m, content: text.trim() } : { id: uid('mem_'), characterId, kind: 'fact', content: text.trim(), createdAt: Date.now(), updatedAt: Date.now() });
    await reload();
    toast('已保存', 'success');
  };
  const del = async (m: MemoryItem) => {
    if (!(await useUI.getState().confirm('删除这条记忆？', m.content, true))) return;
    await deleteMemory(m.id);
    setSel(null);
    await reload();
  };

  const days = sel ? Math.max(0, Math.round((Date.now() - sel.createdAt) / 86400000)) : 0;
  const imp = sel ? importance(sel) : 0;
  return (
    <div className="galaxy">
      <Galaxy memories={mems} selected={sel} onSelect={setSel} />
      <div className="gx-top">
        <Tap className="circle-btn" scale={0.88} onClick={() => useUI.getState().pop()}>
          <IBack />
        </Tap>
        <div style={{ flex: 1 }}>
          <div className="gx-title">记忆星河</div>
          <div style={{ fontSize: 11, color: '#999', letterSpacing: 2 }}>
            {ch?.name} · {mems.length} 颗星
          </div>
        </div>
        <Tap className="circle-btn" scale={0.88} onClick={() => edit()} aria-label="添加">
          <IPlus />
        </Tap>
        <Tap className="circle-btn" scale={0.88} onClick={() => setListOpen(true)} aria-label="列表">
          <IList />
        </Tap>
      </div>
      <AnimatePresence mode="wait">
        {sel ? (
          <motion.div key={sel.id} className="gx-panel" initial={{ opacity: 0, y: 18, filter: 'blur(6px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }} exit={{ opacity: 0, y: 10, filter: 'blur(4px)' }} transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}>
            <div className="t">
              <ISpark />
              <span>{sel.content.length > 14 ? sel.content.slice(0, 14) + '…' : sel.content}</span>
            </div>
            <div className="meta">
              {new Date(sel.createdAt).toLocaleDateString('zh-CN').replace(/\//g, '.')}
              <span className="chip">{tagOf(sel)}</span>
              {sel.kind === 'summary' && <span className="chip">已消化</span>}
            </div>
            <div className="imp">
              <i style={{ width: `${imp * 14}px` }} />
              重要度 {imp}
            </div>
            <div className="stats">
              <div>
                <span>权重</span>L{(0.5 + imp / 22).toFixed(3)}
              </div>
              <div>
                <span>类型</span>
                {sel.kind === 'summary' ? '摘要' : '事实'}
              </div>
              <div>
                <span>记住</span>
                {days} 天
              </div>
              <div>
                <span>字数</span>
                {sel.content.length}
              </div>
            </div>
            <div className="body">{sel.content}</div>
            <div className="acts">
              <button onClick={() => edit(sel)}>编辑</button>
              <button onClick={() => del(sel)}>删除</button>
              <button onClick={() => setSel(null)}>返回星河</button>
            </div>
          </motion.div>
        ) : (
          <motion.div key="hint" className="gx-panel" initial={{ opacity: 0 }} animate={{ opacity: 0.7 }} exit={{ opacity: 0 }} transition={{ delay: 1.6, duration: 0.6 }}>
            <div style={{ fontSize: 12, letterSpacing: 2, color: '#aaa' }}>
              {mems.length ? '轻点一颗星，看看 TA 记得什么 · 拖动旋转 · 双指缩放' : '还没有记忆。多聊聊天，TA 会慢慢记住你 ✦'}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <Sheet open={listOpen} onClose={() => setListOpen(false)} scriptTitle="memories">
        <div className="menu-list">
          {mems.map((m) => (
            <button key={m.id} onClick={() => edit(m)}>
              <span className="ico">{m.kind === 'summary' ? '❀' : '✦'}</span>
              <span style={{ flex: 1, lineHeight: 1.6 }}>{m.content}</span>
              <span
                className="ico"
                onClick={(e) => {
                  e.stopPropagation();
                  void del(m);
                }}
                style={{ color: 'var(--danger)' }}
              >
                ✕
              </span>
            </button>
          ))}
          {!mems.length && <div className="empty">还没有记忆</div>}
        </div>
        <div className="btn-row" style={{ padding: '12px 0 0' }}>
          <Tap className="btn primary block" onClick={() => edit()}>
            添加记忆
          </Tap>
        </div>
      </Sheet>
    </div>
  );
}
