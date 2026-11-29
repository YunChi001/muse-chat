import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { useChat } from '../store/chat';
import { useSettings } from '../store/settings';
import { kvGet, kvSet } from '../db';
import { complete } from '../engine/llm';
import { validateConfig } from '../providers';
import { DEFAULT_CHARACTER_ID } from '../engine/prompt';
import { toast } from '../store/ui';

/* ================= 像素小岛（参考 93186：俯视角农场岛、小动物、名字牌、金币、聊天 HUD） ================= */

const T = 16; // 瓦片像素
const MW = 30, MH = 44;

type Tile = 0 | 1 | 2 | 3 | 4 | 5; // 深水 浅水 沙 草 花 小路

const PAL: Record<string, string> = {
  k: '#2b2033', w: '#ffffff', s: '#ffe0cf', S: '#f5c1a6', h: '#f6d9e6', H: '#d8a7c4', e: '#3b2c4a', p: '#ff9fb8', b: '#8fb7ff', B: '#6b8fd8',
  y: '#ffd166', Y: '#e0a83a', r: '#ef6a5a', R: '#c4473a', o: '#ff9a52', g: '#7bc47f', G: '#4f9a5a', c: '#fff6e8', C: '#e8d6bc', n: '#6b4a3a', N: '#4a3226',
  m: '#9b7fd1', M: '#6f55a8', l: '#f4f0e6', L: '#cfc6b8', t: '#d9935a',
};

const SPR: Record<string, string[]> = {
  // 玩家：白发小天使
  girl: [
    '....hhhh....', '..hhhhhhhh..', '.hhhhhhhhhh.', '.hHsssssshH.', '.hsseseessh.', '.hsseseessh.', '..ssspssss..', '...ssssss...',
    '..bbbwwbbb..', '.sbbbwwbbbs.', '.sbbbbbbbbs.', '..bbbbbbbb..', '..BBBBBBBB..', '...ss..ss...', '...kk..kk...', '............',
  ],
  girl2: [
    '....hhhh....', '..hhhhhhhh..', '.hhhhhhhhhh.', '.hHsssssshH.', '.hsseseessh.', '.hsseseessh.', '..ssspssss..', '...ssssss...',
    '..bbbwwbbb..', '.sbbbwwbbbs.', '.sbbbbbbbbs.', '..bbbbbbbb..', '..BBBBBBBB..', '...ss...ss..', '...kk...kk..', '............',
  ],
  // AI：戴巫师帽的小螃蟹
  crab: [
    '.....mm.....', '....mmmm....', '...mmmymm...', '..mmmmmmmm..', '.MMMMMMMMMM.', '..rrrrrrrr..', 'r.rwkrrwkr.r', 'rrrrrrrrrrrr',
    '.rrrrrrrrrr.', '..rRrRRrRr..', '.r..r..r..r.', '............',
  ],
  crab2: [
    '.....mm.....', '....mmmm....', '...mmmymm...', '..mmmmmmmm..', '.MMMMMMMMMM.', '..rrrrrrrr..', '.rrwkrrwkrr.', 'rrrrrrrrrrrr',
    'r.rrrrrrrr.r', '..rRrRRrRr..', '..r..rr..r..', '............',
  ],
  chick: ['..ww....', '.wkww...', 'owwwww..', '.wwwwww.', '.wwwwww.', '..wwww..', '..y..y..', '........'],
  sheep: ['..llllll..', '.llllllll.', 'kkllllllll', 'kklllllllL', '.lllllllL.', '..k.k.k.k.', '..k.k.k.k.', '..........'],
  tree: [
    '.....GGGGGG.....', '...GGgggggGGG...', '..GggggggggggG..', '.GgggggggggggggG', '.GggggggggggggGG', 'GgggggggggggggGG', 'GGgggggggggggGGG', '.GGGgggggggGGGG.',
    '..GGGGGGGGGGGG..', '....GGGGGGGG....', '......nnnn......', '......nNnn......', '......nnNn......', '.....nnnnnn.....', '................', '................',
  ],
  rock: ['..LLLL..', '.LlllLL.', 'LllllLLL', 'LlllLLLL', '.LLLLLL.', '........'],
  coin: ['.yyyy.', 'yyYYyy', 'yYyyYy', 'yYyyYy', 'yyYYyy', '.yyyy.'],
  flower: ['.p.p.', 'ppypp', '.p.p.', '..g..', '..g..'],
  house: [
    '......RRRR......', '....RRRRRRRR....', '..RRRRRRRRRRRR..', 'RRRRRRRRRRRRRRRR', '.cccccccccccccc.', '.cCCcccccccCCcc.', '.cbbcccnnccbbcc.', '.cbbcccnnccbbcc.',
    '.ccccccnnccccccc', '.ccccccnnccccccc', '................',
  ],
};

const sprCache = new Map<string, HTMLCanvasElement>();
function sprite(name: string): HTMLCanvasElement {
  const hit = sprCache.get(name);
  if (hit) return hit;
  const rows = SPR[name];
  const c = document.createElement('canvas');
  c.width = rows[0].length;
  c.height = rows.length;
  const ctx = c.getContext('2d')!;
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (ch === '.') return;
      ctx.fillStyle = PAL[ch] ?? '#f0f';
      ctx.fillRect(x, y, 1, 1);
    }),
  );
  sprCache.set(name, c);
  return c;
}

function rand(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function makeMap() {
  const r = rand(20261129);
  const tiles: Tile[][] = [];
  const cx = MW / 2, cy = MH / 2;
  const bumps = Array.from({ length: 8 }, () => ({ a: r() * Math.PI * 2, s: 0.6 + r() * 0.5 }));
  for (let y = 0; y < MH; y++) {
    tiles.push([]);
    for (let x = 0; x < MW; x++) {
      const dx = (x - cx) / (MW * 0.42), dy = (y - cy) / (MH * 0.4);
      const ang = Math.atan2(dy, dx);
      let rad = 1;
      for (const b of bumps) rad += Math.cos(ang * 3 + b.a) * 0.04 * b.s;
      const d = Math.hypot(dx, dy) / rad;
      let t: Tile = d > 1.12 ? 0 : d > 1 ? 1 : d > 0.88 ? 2 : 3;
      if (t === 3 && r() < 0.05) t = 4;
      tiles[y].push(t);
    }
  }
  // 小路
  for (let y = Math.floor(cy) - 4; y < cy + 8; y++) tiles[y][Math.floor(cx)] = 5;
  for (let x = Math.floor(cx) - 5; x < cx + 5; x++) tiles[Math.floor(cy) + 3][x] = 5;
  const props: { k: string; x: number; y: number }[] = [];
  const grass = (x: number, y: number) => tiles[Math.floor(y)]?.[Math.floor(x)] === 3;
  props.push({ k: 'house', x: cx - 1, y: cy - 7 });
  for (let i = 0; i < 40; i++) {
    const x = 2 + r() * (MW - 4), y = 2 + r() * (MH - 4);
    if (!grass(x, y) || Math.abs(x - cx) < 3) continue;
    props.push({ k: r() < 0.75 ? 'tree' : 'rock', x, y });
  }
  return { tiles, props };
}

const TILE_COL: Record<Tile, [string, string]> = {
  0: ['#3a8fc4', '#3584b8'],
  1: ['#6cc3df', '#62b8d6'],
  2: ['#f3e2b0', '#ead6a0'],
  3: ['#8fd06f', '#86c768'],
  4: ['#8fd06f', '#86c768'],
  5: ['#d9b98a', '#cfae7e'],
};

interface Ent {
  x: number;
  y: number;
  tx: number;
  ty: number;
  kind: string;
  speed: number;
  flip: boolean;
  wait: number;
  say?: { text: string; until: number };
}

const IDLE_LINES = ['这里的海风好舒服～', '你看那只小羊！', '我捡到一个贝壳 (｡•̀ᴗ-)✧', '要不要一起去海边？', '金币是我的！', '螃蟹也会累的…', '今天天气真好呀', '（横着走）'];

export function IslandPage() {
  const ref = useRef<HTMLCanvasElement>(null);
  const chars = useChat((s) => s.characters);
  const userName = useSettings((s) => s.userName);
  const partner = chars[DEFAULT_CHARACTER_ID] ?? Object.values(chars)[0];
  const [coins, setCoins] = useState(0);
  const [log, setLog] = useState<{ who: string; text: string }[]>([]);
  const [open, setOpen] = useState(true);
  const [input, setInput] = useState('');
  const world = useRef<{ player: Ent; ai: Ent; animals: Ent[]; coins: { x: number; y: number; t: number }[]; map: ReturnType<typeof makeMap> } | null>(null);
  const coinsRef = useRef(0);
  const busy = useRef(false);

  useEffect(() => {
    void kvGet<number>('islandCoins', 0).then((v) => {
      coinsRef.current = v;
      setCoins(v);
    });
  }, []);

  const addLog = (who: string, text: string) => setLog((l) => [...l.slice(-30), { who, text }]);

  const aiSay = (text: string) => {
    const w = world.current;
    if (!w) return;
    w.ai.say = { text, until: performance.now() + 4200 };
    addLog(partner?.name ?? 'TA', text);
  };

  const talk = async (msg: string) => {
    if (!msg.trim() || busy.current) return;
    addLog(userName, msg);
    const w = world.current;
    if (w) w.player.say = { text: msg, until: performance.now() + 3500 };
    const s = useSettings.getState();
    const cfg = s.providerConfig(partner?.model);
    if (validateConfig(cfg) || !partner) {
      setTimeout(() => aiSay(IDLE_LINES[Math.floor(Math.random() * IDLE_LINES.length)]), 600);
      return;
    }
    busy.current = true;
    try {
      const reply = await complete(
        cfg,
        `你是${partner.name}。${partner.persona}\n你们正在玩一个像素小岛游戏：你变成了一只戴巫师帽的小螃蟹，${s.userName}是白发小天使。岛上有小鸡、小羊、树、石头和一栋小房子，地上会冒出金币，你们一共有 ${coinsRef.current} 金币。用游戏里角色的口吻，只回一句很短的话（不超过20字），可以带颜文字。`,
        msg,
      );
      aiSay(reply.split('\n')[0].slice(0, 40) || '…');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      busy.current = false;
    }
  };

  useEffect(() => {
    const c = ref.current!;
    const ctx = c.getContext('2d')!;
    const map = makeMap();
    const walk = (x: number, y: number) => {
      const t = map.tiles[Math.floor(y)]?.[Math.floor(x)];
      return t === 2 || t === 3 || t === 4 || t === 5;
    };
    const mk = (kind: string, x: number, y: number, speed: number): Ent => ({ x, y, tx: x, ty: y, kind, speed, flip: false, wait: 0 });
    const animals: Ent[] = [];
    const r = rand(7);
    for (let i = 0; i < 9; i++) {
      let x = 0, y = 0;
      do {
        x = 3 + r() * (MW - 6);
        y = 3 + r() * (MH - 6);
      } while (!walk(x, y));
      animals.push(mk(i < 6 ? 'chick' : 'sheep', x, y, i < 6 ? 1.6 : 0.9));
    }
    world.current = { player: mk('girl', MW / 2 + 1, MH / 2 + 3, 4), ai: mk('crab', MW / 2 - 2, MH / 2 + 4, 2.6), animals, coins: [], map };
    const w = world.current;

    let raf = 0;
    let last = performance.now();
    let scale = 3;
    let camX = 0, camY = 0;
    const view = document.createElement('canvas');
    const vctx = view.getContext('2d')!;

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      c.width = c.clientWidth * dpr;
      c.height = c.clientHeight * dpr;
      scale = Math.max(2, Math.round((c.width / (MW * T)) * 1.6));
      view.width = Math.ceil(c.width / scale) + 1;
      view.height = Math.ceil(c.height / scale) + 1;
    };
    resize();
    window.addEventListener('resize', resize);

    const stepEnt = (e: Ent, dt: number) => {
      const dx = e.tx - e.x, dy = e.ty - e.y;
      const d = Math.hypot(dx, dy);
      if (d > 0.05) {
        const s = Math.min(d, e.speed * dt);
        const nx = e.x + (dx / d) * s, ny = e.y + (dy / d) * s;
        if (walk(nx, ny)) {
          e.x = nx;
          e.y = ny;
        } else {
          e.tx = e.x;
          e.ty = e.y;
        }
        if (Math.abs(dx) > 0.01) e.flip = dx < 0;
      } else if ((e.wait -= dt) <= 0) {
        e.wait = 1 + Math.random() * 3;
        const ax = e.x + (Math.random() - 0.5) * 6, ay = e.y + (Math.random() - 0.5) * 6;
        if (walk(ax, ay)) {
          e.tx = ax;
          e.ty = ay;
        }
      }
    };

    let coinTimer = 2;
    let chatTimer = 12;
    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      // 逻辑
      const p = w.player;
      const dp = Math.hypot(p.tx - p.x, p.ty - p.y);
      if (dp > 0.05) {
        const s = Math.min(dp, p.speed * dt);
        const nx = p.x + ((p.tx - p.x) / dp) * s, ny = p.y + ((p.ty - p.y) / dp) * s;
        if (walk(nx, ny)) {
          p.x = nx;
          p.y = ny;
        } else {
          p.tx = p.x;
          p.ty = p.y;
        }
        if (Math.abs(p.tx - p.x) > 0.01) p.flip = p.tx < p.x;
      }
      // AI：偶尔跟着玩家，偶尔去捡金币
      const ai = w.ai;
      if (Math.hypot(ai.tx - ai.x, ai.ty - ai.y) < 0.1 && (ai.wait -= dt) <= 0) {
        ai.wait = 1.5 + Math.random() * 3;
        const coin = w.coins[0];
        if (coin && Math.random() < 0.5) {
          ai.tx = coin.x;
          ai.ty = coin.y;
        } else if (Math.random() < 0.6) {
          ai.tx = p.x + (Math.random() - 0.5) * 3;
          ai.ty = p.y + 1 + Math.random() * 1.5;
        } else {
          ai.tx = ai.x + (Math.random() - 0.5) * 7;
          ai.ty = ai.y + (Math.random() - 0.5) * 7;
        }
      }
      stepEnt(ai, dt);
      for (const a of w.animals) stepEnt(a, dt);
      // 金币
      if ((coinTimer -= dt) <= 0 && w.coins.length < 6) {
        coinTimer = 3 + Math.random() * 4;
        const x = 3 + Math.random() * (MW - 6), y = 3 + Math.random() * (MH - 6);
        if (walk(x, y)) w.coins.push({ x, y, t: now });
      }
      w.coins = w.coins.filter((cn) => {
        for (const e of [p, ai]) {
          if (Math.hypot(e.x - cn.x, e.y - cn.y) < 0.8) {
            coinsRef.current += 10;
            setCoins(coinsRef.current);
            void kvSet('islandCoins', coinsRef.current);
            if (e === ai && Math.random() < 0.35) aiSay(['捡到啦！', '+10 嘿嘿', '这个归我 (๑˃ᴗ˂)ﻭ'][Math.floor(Math.random() * 3)]);
            return false;
          }
        }
        return true;
      });
      if ((chatTimer -= dt) <= 0) {
        chatTimer = 18 + Math.random() * 20;
        if (!busy.current) aiSay(IDLE_LINES[Math.floor(Math.random() * IDLE_LINES.length)]);
      }

      // 相机跟随
      const vw = view.width, vh = view.height;
      camX += (p.x * T - vw / 2 - camX) * 0.08;
      camY += (p.y * T - vh / 2 - camY) * 0.08;
      camX = Math.max(-T * 2, Math.min(MW * T - vw + T * 2, camX));
      camY = Math.max(-T * 2, Math.min(MH * T - vh + T * 2, camY));
      const ox = Math.round(camX), oy = Math.round(camY);

      // 绘制
      vctx.imageSmoothingEnabled = false;
      vctx.fillStyle = TILE_COL[0][0];
      vctx.fillRect(0, 0, vw, vh);
      const x0 = Math.max(0, Math.floor(ox / T)), y0 = Math.max(0, Math.floor(oy / T));
      for (let y = y0; y < Math.min(MH, y0 + Math.ceil(vh / T) + 2); y++)
        for (let x = x0; x < Math.min(MW, x0 + Math.ceil(vw / T) + 2); x++) {
          const t = map.tiles[y][x];
          vctx.fillStyle = TILE_COL[t][(x + y) % 2];
          vctx.fillRect(x * T - ox, y * T - oy, T, T);
          if (t === 0 && (x * 7 + y * 3 + Math.floor(now / 600)) % 11 === 0) {
            vctx.fillStyle = 'rgba(255,255,255,0.35)';
            vctx.fillRect(x * T - ox + 4, y * T - oy + 8, 6, 1);
          }
          if (t === 1 && (x + y + Math.floor(now / 400)) % 5 === 0) {
            vctx.fillStyle = 'rgba(255,255,255,0.5)';
            vctx.fillRect(x * T - ox + 2, y * T - oy + 6, 4, 1);
          }
          if (t === 4) vctx.drawImage(sprite('flower'), x * T - ox + 5, y * T - oy + 5);
        }
      // y 排序绘制实体
      const drawables: { y: number; f: () => void }[] = [];
      for (const pr of map.props) {
        const sp = sprite(pr.k);
        drawables.push({ y: pr.y, f: () => vctx.drawImage(sp, Math.round(pr.x * T - ox - sp.width / 2), Math.round(pr.y * T - oy - sp.height + 4)) });
      }
      for (const cn of w.coins) {
        const bob = Math.sin((now - cn.t) / 200) * 1.5;
        drawables.push({ y: cn.y, f: () => vctx.drawImage(sprite('coin'), Math.round(cn.x * T - ox - 3), Math.round(cn.y * T - oy - 6 + bob)) });
      }
      const ents: Ent[] = [...w.animals, ai, p];
      for (const e of ents) {
        const moving = Math.hypot(e.tx - e.x, e.ty - e.y) > 0.05;
        const frame = moving && Math.floor(now / 160) % 2 ? 2 : 1;
        const name = e.kind === 'girl' ? (frame === 2 ? 'girl2' : 'girl') : e.kind === 'crab' ? (frame === 2 ? 'crab2' : 'crab') : e.kind;
        const sp = sprite(name);
        drawables.push({
          y: e.y,
          f: () => {
            const px = Math.round(e.x * T - ox), py = Math.round(e.y * T - oy);
            vctx.fillStyle = 'rgba(0,0,0,0.18)';
            vctx.fillRect(px - sp.width / 2 + 1, py - 1, sp.width - 2, 2);
            vctx.save();
            if (e.flip) {
              vctx.translate(px, 0);
              vctx.scale(-1, 1);
              vctx.translate(-px, 0);
            }
            const bob = e.kind === 'girl' && !moving ? Math.round(Math.sin(now / 400)) : 0;
            vctx.drawImage(sp, px - Math.floor(sp.width / 2), py - sp.height + bob);
            vctx.restore();
          },
        });
      }
      drawables.sort((a, b) => a.y - b.y).forEach((d) => d.f());

      // 昼夜
      const h = new Date().getHours();
      if (h >= 19 || h < 6) {
        vctx.fillStyle = 'rgba(30,20,70,0.32)';
        vctx.fillRect(0, 0, vw, vh);
      } else if (h >= 17) {
        vctx.fillStyle = 'rgba(255,140,80,0.10)';
        vctx.fillRect(0, 0, vw, vh);
      }

      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(view, 0, 0, vw * scale, vh * scale);

      // 名字牌与气泡（高清绘制）
      const dpr = c.width / c.clientWidth;
      const tag = (e: Ent, label: string, badge: string, color: string) => {
        const sx = (e.x * T - ox) * scale, sy = (e.y * T - oy - 18) * scale;
        ctx.font = `bold ${11 * dpr}px "Courier New", "Noto Sans CJK SC", monospace`;
        const tw = ctx.measureText(label).width + 10 * dpr;
        ctx.fillStyle = 'rgba(43,32,51,0.82)';
        ctx.fillRect(sx - tw / 2, sy - 16 * dpr, tw, 15 * dpr);
        ctx.fillStyle = color;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, sx, sy - 8.5 * dpr);
        ctx.fillStyle = '#ffd166';
        ctx.font = `${9 * dpr}px "Noto Sans CJK SC", sans-serif`;
        ctx.fillText(badge, sx, sy - 22 * dpr);
        if (e.say && e.say.until > now) {
          ctx.font = `${12 * dpr}px "Courier New", "Noto Sans CJK SC", monospace`;
          const text = e.say.text.length > 18 ? e.say.text.slice(0, 18) + '…' : e.say.text;
          const bw = ctx.measureText(text).width + 16 * dpr, bh = 22 * dpr;
          const bx = sx - bw / 2, by = sy - 52 * dpr;
          ctx.fillStyle = '#fffdf5';
          ctx.fillRect(bx, by, bw, bh);
          ctx.strokeStyle = '#3a2e48';
          ctx.lineWidth = 2 * dpr;
          ctx.strokeRect(bx, by, bw, bh);
          ctx.fillStyle = '#fffdf5';
          ctx.fillRect(sx - 4 * dpr, by + bh - 1, 8 * dpr, 5 * dpr);
          ctx.fillStyle = '#3a2e48';
          ctx.fillText(text, sx, by + bh / 2 + 1);
        }
      };
      tag(p, userName, '✦ 小天使', '#ffffff');
      tag(ai, partner?.name ?? 'Dawn', '♛ 巫师蟹', '#ffd1e0');
      ctx.textAlign = 'start';
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);

    const tap = (ev: PointerEvent) => {
      const rect = c.getBoundingClientRect();
      const dpr = c.width / rect.width;
      const wx = ((ev.clientX - rect.left) * dpr) / scale + camX;
      const wy = ((ev.clientY - rect.top) * dpr) / scale + camY;
      const tx = wx / T, ty = wy / T;
      // 点到角色：互动
      if (Math.hypot(tx - w.ai.x, ty - (w.ai.y - 0.5)) < 1.2) {
        aiSay(['干嘛戳我 (｀へ´)', '嘿嘿 痒', '要一起捡金币吗', '螃蟹钳！✂'][Math.floor(Math.random() * 4)]);
        return;
      }
      for (const a of w.animals)
        if (Math.hypot(tx - a.x, ty - (a.y - 0.3)) < 0.9) {
          a.say = { text: a.kind === 'chick' ? '咕咕！' : '咩～', until: performance.now() + 1500 };
          addLog(a.kind === 'chick' ? '小鸡' : '小羊', a.kind === 'chick' ? '咕咕！' : '咩～');
          return;
        }
      if (walk(tx, ty)) {
        w.player.tx = tx;
        w.player.ty = ty;
      }
    };
    c.addEventListener('pointerdown', tap);
    setTimeout(() => aiSay('我看到岛了！我现在是小螃蟹 🦀'), 1200);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      c.removeEventListener('pointerdown', tap);
    };
  }, [partner?.id, userName]);

  return (
    <div className="island-wrap">
      <canvas ref={ref} />
      <div className="island-top">
        <div className="px-coin">◎ {coins}</div>
        <span style={{ flex: 1 }} />
        <div className="px-coin" style={{ color: '#fff' }}>
          ☀ Muse Island
        </div>
      </div>
      <div className="hud">
        <AnimatePresence>
          {open && (
            <motion.div className="hud-chat" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10 }}>
              {log.length === 0 && <div className="ln">聊天 · 还没人说话</div>}
              {log.slice(-6).map((l, i) => (
                <div className="ln" key={i}>
                  <b>{l.who}</b>：{l.text}
                </div>
              ))}
            </motion.div>
          )}
        </AnimatePresence>
        <div className="hud-row">
          <input
            className="px-input"
            value={input}
            placeholder="说话…"
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                void talk(input);
                setInput('');
              }
            }}
          />
          <button
            className="px-btn"
            onClick={() => {
              void talk(input);
              setInput('');
            }}
          >
            说话
          </button>
          <button className="px-btn" onClick={() => setOpen((o) => !o)}>
            {open ? '收起' : '展开'}
          </button>
        </div>
      </div>
    </div>
  );
}
