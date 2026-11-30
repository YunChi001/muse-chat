/**
 * 角色“动作”标签（轻量工具调用）。模型在回复里写这些标签，App 解析并执行，
 * 并在思考块里显示为步骤（参考截图中的 “⏰ 定唤醒”“♪ 听歌”“🔍 看位置”）。
 *
 *   <remind at="2026-11-30 08:00">起床去上课</remind>   设提醒（系统通知）
 *   <remember>他不吃香菜</remember>                      写进长期记忆
 *   <sticker>蹭蹭</sticker>                              发一张用户导入的表情包
 *   <nudge/>                                             拍一拍对方
 */
export type Action =
  | { type: 'remind'; at: number; title: string; raw: string }
  | { type: 'remember'; content: string }
  | { type: 'sticker'; name: string }
  | { type: 'nudge' };

const TAG_RE = /<remind\s+at\s*=\s*["“]?([^"”>]+)["”]?\s*>([\s\S]*?)<\/remind>|<remember>([\s\S]*?)<\/remember>|<sticker>([\s\S]*?)<\/sticker>|<nudge\s*\/?>(?:<\/nudge>)?/gi;

/** 解析 “2026-11-30 08:00” / “08:00” / “明天 8:00” 等时间 */
export function parseWhen(raw: string, now = new Date()): number | null {
  const s = raw.trim();
  let m = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?\s*(\d{1,2})[:：点](\d{1,2})?/.exec(s);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3], +m[4], m[5] ? +m[5] : 0).getTime();
  m = /^(\d{1,2})[-/.月](\d{1,2})日?\s*(\d{1,2})[:：点](\d{1,2})?/.exec(s);
  if (m) return new Date(now.getFullYear(), +m[1] - 1, +m[2], +m[3], m[4] ? +m[4] : 0).getTime();
  m = /^(今天|明天|后天)?\s*(早上|上午|中午|下午|晚上|凌晨)?\s*(\d{1,2})[:：点](\d{1,2}|半)?/.exec(s);
  if (m) {
    const d = new Date(now);
    if (m[1] === '明天') d.setDate(d.getDate() + 1);
    if (m[1] === '后天') d.setDate(d.getDate() + 2);
    let h = +m[3];
    if ((m[2] === '下午' || m[2] === '晚上') && h < 12) h += 12;
    const min = m[4] === '半' ? 30 : m[4] ? +m[4] : 0;
    d.setHours(h, min, 0, 0);
    if (!m[1] && d.getTime() <= now.getTime()) d.setDate(d.getDate() + 1);
    return d.getTime();
  }
  m = /^(\d+)\s*(分钟|小时)后?$/.exec(s);
  if (m) return now.getTime() + +m[1] * (m[2] === '小时' ? 3600000 : 60000);
  return null;
}

export function extractActions(text: string, now = new Date()): { text: string; actions: Action[] } {
  const actions: Action[] = [];
  const out = text.replace(TAG_RE, (_all, at, title, remember, sticker) => {
    if (at !== undefined) {
      const ts = parseWhen(at, now);
      if (ts) actions.push({ type: 'remind', at: ts, title: String(title).trim() || '提醒', raw: at });
    } else if (remember !== undefined) {
      if (String(remember).trim()) actions.push({ type: 'remember', content: String(remember).trim() });
    } else if (sticker !== undefined) {
      actions.push({ type: 'sticker', name: String(sticker).trim() });
    } else {
      actions.push({ type: 'nudge' });
    }
    return '';
  });
  return { text: out.replace(/\s{2,}/g, ' ').trim(), actions };
}

/** 去掉未闭合的半截标签（流式展示时用） */
export function stripPartialTags(text: string): string {
  return text.replace(TAG_RE, '').replace(/<(remind|remember|sticker|nudge)[^>]*>?[^<]*$/i, '').replace(/<[a-z]*$/i, '');
}

export const ACTIONS_PROMPT = (stickers: string[]) =>
  `【你可以做的小动作（需要时才用，标签单独一行，对方看不到标签本身）】
- 设提醒/闹钟：<remind at="YYYY-MM-DD HH:mm">提醒内容</remind>（比如对方说要早起、要吃药、约好的事）
- 记住重要的事：<remember>关于对方的一句事实</remember>
- 拍一拍对方：<nudge/>${stickers.length ? `\n- 发表情包：<sticker>名字</sticker>，可用：${stickers.slice(0, 40).join('、')}` : ''}`;

/* ---- 工具调用日志：动作 → 工具名 / 中文短标签 / 参数 JSON ---- */
export const TOOL_NAMES: Record<Action['type'], string> = { remind: 'set_reminder', remember: 'remember', sticker: 'send_sticker', nudge: 'nudge' };
export const TOOL_LABELS: Record<Action['type'], string> = { remind: '定提醒', remember: '记下来', sticker: '挑表情包', nudge: '拍一拍' };

export function actionArgs(a: Action): string {
  if (a.type === 'remind') return JSON.stringify({ at: new Date(a.at).toISOString(), title: a.title });
  if (a.type === 'remember') return JSON.stringify({ content: a.content });
  if (a.type === 'sticker') return JSON.stringify({ name: a.name });
  return '{}';
}

