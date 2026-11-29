import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { TextToSpeech } from '@capacitor-community/text-to-speech';
import { useChat } from '../store/chat';
import { useSettings } from '../store/settings';
import { useUI, toast } from '../store/ui';
import { Avatar, Tap } from '../components/ui';
import { IMinimize, IPhone, ISend } from '../components/Icons';
import { createProvider, validateConfig, toChineseError } from '../providers';
import { buildContext, buildSystemPrompt } from '../engine/prompt';
import { ThinkTagParser } from '../providers/thinkParser';
import { db } from '../db';
import { uid } from '../lib/util';

/** 有机形变的同心光环（参考 93182 语音通话页） */
function Blob({ level }: { level: React.MutableRefObject<number> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    const ctx = c.getContext('2d')!;
    let raf = 0;
    let amp = 0.2;
    const dust = Array.from({ length: 70 }, () => ({ a: Math.random() * Math.PI * 2, r: 0.25 + Math.random() * 0.75, s: Math.random() * 1.4 + 0.3, v: (Math.random() - 0.5) * 0.002 }));
    const color = getComputedStyle(document.documentElement).getPropertyValue('--text').trim() || '#555';
    const draw = (now: number) => {
      if (!c.clientWidth || !c.clientHeight) {
        raf = requestAnimationFrame(draw);
        return;
      }
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (c.width !== c.clientWidth * dpr) {
        c.width = c.clientWidth * dpr;
        c.height = c.clientHeight * dpr;
      }
      const W = c.width, H = c.height, cx = W / 2, cy = H / 2, R = Math.min(W, H) * 0.3;
      amp += (level.current - amp) * 0.08;
      ctx.clearRect(0, 0, W, H);
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 1.1);
      g.addColorStop(0, 'rgba(120,120,130,0.35)');
      g.addColorStop(0.6, 'rgba(160,160,170,0.12)');
      g.addColorStop(1, 'rgba(160,160,170,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 1.1, 0, Math.PI * 2);
      ctx.fill();
      const t = now / 1000;
      ctx.strokeStyle = color;
      for (let k = 0; k < 5; k++) {
        ctx.globalAlpha = 0.55 - k * 0.08;
        ctx.lineWidth = (1.1 - k * 0.12) * dpr;
        ctx.beginPath();
        for (let i = 0; i <= 120; i++) {
          const a = (i / 120) * Math.PI * 2;
          const wob =
            Math.sin(a * 3 + t * (0.9 + k * 0.2) + k) * (0.05 + amp * 0.07) +
            Math.sin(a * 5 - t * 1.3 + k * 2) * (0.03 + amp * 0.05) +
            Math.sin(a * 2 + t * 0.6) * 0.03;
          const r = R * (0.82 + k * 0.09) * (1 + wob);
          const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = color;
      for (const d of dust) {
        d.a += d.v;
        const rr = R * 1.6 * d.r + Math.sin(t + d.a * 3) * 4;
        ctx.globalAlpha = 0.25 + 0.25 * Math.sin(t * 2 + d.a * 5);
        ctx.fillRect(cx + Math.cos(d.a) * rr, cy + Math.sin(d.a) * rr, d.s * dpr, d.s * dpr);
      }
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} />;
}

async function speak(text: string, rate: number, onEnd: () => void) {
  const clean = text.replace(/[\(（][^)）]*[\)）]/g, '').replace(/[~～♡✧✦]/g, '');
  try {
    if (Capacitor.isNativePlatform()) {
      await TextToSpeech.speak({ text: clean, lang: 'zh-CN', rate, pitch: 1.05, volume: 1, category: 'playback' });
    } else if ('speechSynthesis' in window) {
      await new Promise<void>((res) => {
        const u = new SpeechSynthesisUtterance(clean);
        u.lang = 'zh-CN';
        u.rate = rate;
        u.onend = () => res();
        u.onerror = () => res();
        speechSynthesis.speak(u);
      });
    } else await new Promise((r) => setTimeout(r, Math.min(6000, clean.length * 180)));
  } catch {
    await new Promise((r) => setTimeout(r, Math.min(6000, clean.length * 180)));
  }
  onEnd();
}

export function CallPage({ convId, characterId }: { convId: string; characterId: string }) {
  const ch = useChat((s) => s.characters[characterId]);
  const s = useSettings();
  const [sec, setSec] = useState(0);
  const [state, setState] = useState<'connecting' | 'listening' | 'thinking' | 'speaking'>('connecting');
  const [sub, setSub] = useState('');
  const [input, setInput] = useState('');
  const level = useRef(0.1);
  const ctrl = useRef<AbortController | null>(null);
  const lines = useRef<{ who: 'me' | 'ai'; text: string }[]>([]);
  const started = useRef(Date.now());

  const say = async (userText?: string) => {
    if (!ch) return;
    const cfg = s.providerConfig(ch.model);
    const bad = validateConfig(cfg);
    if (bad) {
      toast(bad.message, 'error');
      setState('listening');
      return;
    }
    if (userText) lines.current.push({ who: 'me', text: userText });
    setState('thinking');
    level.current = 0.25;
    ctrl.current?.abort();
    const ac = new AbortController();
    ctrl.current = ac;
    try {
      const chat = useChat.getState();
      const history = await chat.loadMessages(convId);
      const names: Record<string, string> = { me: s.userName };
      const ctx = buildContext(history, characterId, names, { limit: 16, group: false, vision: false, userName: s.userName });
      for (const l of lines.current) ctx.push({ role: l.who === 'me' ? 'user' : 'assistant', content: l.text });
      if (!ctx.length || ctx[ctx.length - 1].role !== 'user') ctx.push({ role: 'user', content: '（电话接通了）' });
      const mems = await db.memories.where('characterId').equals(characterId).toArray();
      const system =
        buildSystemPrompt({ character: ch, userName: s.userName, memories: mems, innerThoughts: false }) +
        '\n\n【现在你们在打语音电话】说话要口语、自然、简短，一次说 1~2 句，不要用颜文字和表情符号，不要换行，不要动作描写。';
      const think = new ThinkTagParser();
      let text = '';
      for await (const d of createProvider(cfg).stream({ system, messages: ctx, model: cfg.model, temperature: cfg.temperature, maxTokens: 300, signal: ac.signal })) {
        if (d.content) {
          text += think.feed(d.content).content;
          setSub(text.replace(/\n/g, ' '));
        }
      }
      text = (text + think.flush().content).replace(/\n+/g, ' ').trim();
      if (ac.signal.aborted || !text) return;
      lines.current.push({ who: 'ai', text });
      setSub(text);
      setState('speaking');
      level.current = 1;
      await speak(text, s.ttsRate, () => {
        level.current = 0.15;
        setState('listening');
      });
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') {
        toast(toChineseError(e).message, 'error');
        setState('listening');
      }
    }
  };

  useEffect(() => {
    const t = setInterval(() => setSec(Math.floor((Date.now() - started.current) / 1000)), 500);
    const k = setTimeout(() => void say(), 900);
    return () => {
      clearInterval(t);
      clearTimeout(k);
      ctrl.current?.abort();
      if (Capacitor.isNativePlatform()) void TextToSpeech.stop().catch(() => {});
      else if ('speechSynthesis' in window) speechSynthesis.cancel();
    };
  }, []);

  const hangup = async () => {
    ctrl.current?.abort();
    const dur = Math.floor((Date.now() - started.current) / 1000);
    const chat = useChat.getState();
    let at = Date.now() - lines.current.length * 10;
    for (const l of lines.current)
      await chat.addMessage({ id: uid('m_'), convId, senderId: l.who === 'me' ? 'me' : characterId, type: 'text', content: l.text, createdAt: at++, status: 'read' });
    await chat.addMessage({ id: uid('m_'), convId, senderId: 'system-ctx', type: 'system', content: `语音通话 ${String(Math.floor(dur / 60)).padStart(2, '0')}:${String(dur % 60).padStart(2, '0')}`, createdAt: at++, status: 'sent' });
    useUI.getState().pop();
  };

  const label = { connecting: '正在接通…', listening: '在听你说…', thinking: `${ch?.name ?? 'TA'} 在想…`, speaking: `${ch?.name ?? 'TA'} 在说…` }[state];

  return (
    <div className="call">
      <div className="top">
        <Tap className="circle-btn" scale={0.88} onClick={() => useUI.getState().pop()} aria-label="最小化">
          <IMinimize />
        </Tap>
      </div>
      <div className="who">
        <b>{ch?.name}</b>
        <span>
          {String(Math.floor(sec / 60)).padStart(2, '0')}:{String(sec % 60).padStart(2, '0')}
        </span>
      </div>
      <Blob level={level} />
      <AnimatePresence mode="wait">
        <motion.div key={state} className="state" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.2 }}>
          {label}
        </motion.div>
      </AnimatePresence>
      {sub && (
        <div className="sub">
          <Avatar src={ch?.avatar} size={30} />
          <p>{sub}</p>
        </div>
      )}
      <div className="bottom">
        <div className="input-pill" style={{ flex: 1 }}>
          <textarea
            rows={1}
            value={input}
            placeholder="说点什么…"
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (input.trim()) void say(input.trim());
                setInput('');
              }
            }}
            style={{ paddingLeft: 12 }}
          />
          <Tap
            className="icon-btn"
            scale={0.85}
            onClick={() => {
              if (input.trim()) void say(input.trim());
              setInput('');
            }}
          >
            <ISend />
          </Tap>
        </div>
        <Tap className="hangup" scale={0.88} onClick={() => void hangup()} aria-label="挂断">
          <IPhone />
        </Tap>
      </div>
    </div>
  );
}
