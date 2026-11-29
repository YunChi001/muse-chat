export interface LrcLine {
  time: number; // 秒
  text: string;
}

/** 解析 .lrc 歌词：支持一行多时间标签、[mm:ss.xx] / [mm:ss:xx] / [mm:ss]、offset 标签 */
export function parseLrc(src: string): LrcLine[] {
  const lines: LrcLine[] = [];
  let offset = 0;
  for (const raw of src.split(/\r?\n/)) {
    const off = /^\[offset:\s*([+-]?\d+)\]/i.exec(raw.trim());
    if (off) {
      offset = Number(off[1]) / 1000;
      continue;
    }
    const tags = [...raw.matchAll(/\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g)];
    if (!tags.length) continue;
    const text = raw.replace(/\[[^\]]*\]/g, '').trim();
    for (const t of tags) {
      const frac = t[3] ? Number(t[3]) / Math.pow(10, t[3].length) : 0;
      lines.push({ time: Number(t[1]) * 60 + Number(t[2]) + frac, text });
    }
  }
  return lines
    .map((l) => ({ ...l, time: Math.max(0, l.time - offset) }))
    .sort((a, b) => a.time - b.time);
}

/** 二分查找当前歌词行 */
export function currentLineIndex(lines: LrcLine[], t: number): number {
  let lo = 0, hi = lines.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].time <= t + 0.05) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}
