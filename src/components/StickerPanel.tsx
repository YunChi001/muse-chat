/**
 * 表情包面板（v1.3）：最近 / 收藏 / 团子（内置动态贴纸）/ Emoji / 颜文字 / 用户导入的表情包；按标签搜索；
 * 网格虚拟化（只渲染可见的几行），长按收藏或删除。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { db, kvGet, kvSet } from '../db';
import type { Sticker } from '../types';
import { BUILTIN_PACK, builtinStickers, EMOJIS, matchSticker } from '../lib/stickerPacks';
import { KAOMOJI } from '../lib/kaomoji';
import { fileToDataURL, pickFiles, resizeImage, uid } from '../lib/util';
import { toast, useUI } from '../store/ui';

type Tab = 'recent' | 'fav' | 'builtin' | 'emoji' | 'kao' | `pack:${string}`;

export async function markStickerUsed(s: Sticker) {
  const ids = await kvGet<string[]>('stickerRecent', []);
  await kvSet('stickerRecent', [s.id, ...ids.filter((x) => x !== s.id)].slice(0, 32));
  if (!s.id.startsWith('builtin_')) await db.stickers.update(s.id, { usedAt: Date.now() }).catch(() => {});
}

/** 收藏一张图片为表情（长按任意收到的图片） */
export async function addFavSticker(image: string, name = '收藏') {
  await db.stickers.put({ id: uid('stk_'), name, image, createdAt: Date.now(), pack: '收藏', fav: true, tags: [name] });
}

/** 导入表情包（支持 GIF / WebP 动图，原样保存） */
export async function importStickerPack(): Promise<number> {
  const files = await pickFiles('image/*', true);
  if (!files.length) return 0;
  const pack = (await useUI.getState().prompt('表情包名字', { placeholder: '比如：猫猫', value: '我的表情' }))?.trim();
  if (!pack) return 0;
  let n = 0;
  for (const f of files) {
    const animated = /gif|webp/.test(f.type);
    const image = animated && f.size < 1.2 * 1024 * 1024 ? await fileToDataURL(f) : await resizeImage(f, 360, 0.86);
    const base = f.name.replace(/\.[^.]+$/, '').slice(0, 16) || `${pack}${n + 1}`;
    await db.stickers.put({ id: uid('stk_'), name: base, image, createdAt: Date.now() + n, pack, tags: [base, pack] });
    n++;
  }
  return n;
}

const ROW = 78;

function VirtualGrid<T>({ items, render, keyOf, min = 70 }: { items: T[]; render: (t: T) => React.ReactNode; keyOf: (t: T) => string; min?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(360);
  const [top, setTop] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const cols = Math.max(3, Math.floor((w + 8) / (min + 8)));
  const rows = Math.ceil(items.length / cols);
  const H = 236;
  const first = Math.max(0, Math.floor(top / ROW) - 2);
  const last = Math.min(rows, Math.ceil((top + H) / ROW) + 2);
  const cells: React.ReactNode[] = [];
  for (let r = first; r < last; r++)
    for (let c = 0; c < cols; c++) {
      const it = items[r * cols + c];
      if (!it) break;
      cells.push(
        <div key={keyOf(it)} className="vg-cell" style={{ top: r * ROW, left: `calc(${(100 / cols) * c}% + 4px)`, width: `calc(${100 / cols}% - 8px)` }}>
          {render(it)}
        </div>,
      );
    }
  return (
    <div className="vg" ref={ref} style={{ height: H }} onScroll={(e) => setTop((e.target as HTMLDivElement).scrollTop)}>
      <div style={{ height: rows * ROW, position: 'relative' }}>{cells}</div>
    </div>
  );
}

export function StickerPanel({ onSticker, onText }: { onSticker: (s: Sticker) => void; onText: (t: string) => void }) {
  const [tab, setTab] = useState<Tab>('builtin');
  const [q, setQ] = useState('');
  const [mine, setMine] = useState<Sticker[]>([]);
  const [recent, setRecent] = useState<string[]>([]);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    void db.stickers.toArray().then(setMine);
    void kvGet<string[]>('stickerRecent', []).then(setRecent);
  }, [tick]);
  const builtin = builtinStickers();
  const packs = useMemo(() => [...new Set(mine.map((s) => s.pack || '我的表情'))].filter((p) => p !== '收藏'), [mine]);
  const all = useMemo(() => [...builtin, ...mine], [builtin, mine]);

  const list: Sticker[] = useMemo(() => {
    let l: Sticker[];
    if (q.trim()) l = all.filter((s) => matchSticker(s, q));
    else if (tab === 'recent') l = recent.map((id) => all.find((s) => s.id === id)).filter(Boolean) as Sticker[];
    else if (tab === 'fav') l = mine.filter((s) => s.fav);
    else if (tab === 'builtin') l = builtin;
    else if (tab.startsWith('pack:')) l = mine.filter((s) => (s.pack || '我的表情') === tab.slice(5));
    else l = [];
    return l;
  }, [tab, q, all, recent, mine, builtin]);

  const longPress = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressed = useRef(false);
  const onLong = async (s: Sticker) => {
    pressed.current = true;
    if (s.id.startsWith('builtin_')) {
      await addFavSticker(s.image, s.name);
      toast('已收藏 ✦');
    } else if (await useUI.getState().confirm(s.fav ? `取消收藏「${s.name}」？` : `收藏「${s.name}」？`, s.pack ? `表情包：${s.pack}。在设置 → 聊天里可以删除表情。` : undefined)) {
      await db.stickers.update(s.id, { fav: !s.fav });
    }
    setTick((t) => t + 1);
  };

  const tabs: [Tab, string][] = [
    ['recent', '最近'],
    ['fav', '收藏'],
    ['builtin', BUILTIN_PACK],
    ['emoji', 'Emoji'],
    ['kao', '颜文字'],
    ...packs.map((p) => [`pack:${p}`, p] as [Tab, string]),
  ];

  return (
    <div className="stk-panel">
      <div className="stk-top">
        <input className="stk-search" placeholder="搜索表情（标签 / 名字）" value={q} onChange={(e) => setQ(e.target.value)} />
        <button
          className="stk-import"
          onClick={async () => {
            const n = await importStickerPack();
            if (n) {
              toast(`导入了 ${n} 张表情 ✦`, 'success');
              setTick((t) => t + 1);
            }
          }}
        >
          ＋导入
        </button>
      </div>
      {!q && (
        <div className="stk-tabs">
          {tabs.map(([k, l]) => (
            <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
              {l}
            </button>
          ))}
        </div>
      )}
      {!q && tab === 'emoji' ? (
        <VirtualGrid
          items={EMOJIS}
          min={44}
          keyOf={(e) => e.e}
          render={(e) => (
            <button className="emoji-cell" onClick={() => onText(e.e)} title={e.tags}>
              {e.e}
            </button>
          )}
        />
      ) : !q && tab === 'kao' ? (
        <div className="kaomoji-grid">
          {Object.values(KAOMOJI)
            .flat()
            .map((k) => (
              <button key={k} onClick={() => onText(k)}>
                {k}
              </button>
            ))}
        </div>
      ) : list.length ? (
        <VirtualGrid
          items={list}
          keyOf={(s) => s.id}
          render={(s) => (
            <button
              className="stk-cell"
              onPointerDown={() => {
                pressed.current = false;
                longPress.current = setTimeout(() => void onLong(s), 480);
              }}
              onPointerUp={() => longPress.current && clearTimeout(longPress.current)}
              onPointerLeave={() => longPress.current && clearTimeout(longPress.current)}
              onClick={() => {
                if (pressed.current) return;
                void markStickerUsed(s);
                onSticker(s);
              }}
            >
              <img src={s.image} alt={s.name} loading="lazy" decoding="async" />
              {s.fav && <i className="stk-fav">★</i>}
            </button>
          )}
        />
      ) : (
        <div className="stk-empty">{q ? '没有找到这个表情' : tab === 'recent' ? '最近用过的表情会出现在这里' : tab === 'fav' ? '长按聊天里的图片或表情即可收藏' : '还没有表情，点「＋导入」添加'}</div>
      )}
    </div>
  );
}
