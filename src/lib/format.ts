/** 思考耗时：2.9s / 1m29s（参考 93188） */
export function fmtThinkDur(ms: number): string {
  const s = Math.max(0, ms) / 1000;
  if (s < 60) return `${s.toFixed(1)}s`;
  const m = Math.floor(s / 60);
  return `${m}m${Math.round(s - m * 60)}s`;
}

/** 参考截图里的时间格式：凌晨12:28 / 早上8:05 / 夜晚10:24 */
export function periodTime(ts: number): string {
  const d = new Date(ts);
  const h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  let p = '凌晨';
  if (h >= 5 && h < 8) p = '清晨';
  else if (h >= 8 && h < 11) p = '早上';
  else if (h >= 11 && h < 13) p = '中午';
  else if (h >= 13 && h < 18) p = '下午';
  else if (h >= 18 && h < 20) p = '傍晚';
  else if (h >= 20) p = '夜晚';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${p}${h12}:${m}`;
}

/** 把思考文本拆成短行（参考截图中每句一行） */
export function thoughtLines(text: string): string[] {
  return text
    .replace(/\r/g, '')
    .split(/\n+|(?<=[。！？!?])\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function daysBetween(a: number, b: number) {
  const da = new Date(a); da.setHours(0, 0, 0, 0);
  const db = new Date(b); db.setHours(0, 0, 0, 0);
  return Math.round((db.getTime() - da.getTime()) / 86400000);
}
