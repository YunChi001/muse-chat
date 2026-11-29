import { extractActions, parseWhen } from '../src/engine/actions';
import { parseLrc, currentLineIndex } from '../src/music/lrc';
import { guessFromFilename } from '../src/music/id3';
import { validateBackup } from '../src/lib/backup';
import { isDuplicateFact } from '../src/engine/memory';
import { fmtThinkDur, periodTime, thoughtLines } from '../src/lib/format';
import { typingDelay } from '../src/engine/delays';
import { buildContext, buildSystemPrompt, DEFAULT_CHARACTER } from '../src/engine/prompt';
import { isReasoningModel, extractJson } from '../src/engine/llm';
import type { Message } from '../src/types';

describe('actions', () => {
  it('extracts remind/remember/sticker/nudge tags', () => {
    const now = new Date(2026, 10, 29, 20, 0);
    const r = extractActions('好呀<remind at="2026-11-30 08:00">起床</remind>', now);
    expect(r.text).toBe('好呀');
    expect(r.actions[0]).toMatchObject({ type: 'remind', title: '起床', at: new Date(2026, 10, 30, 8, 0).getTime() });
    expect(extractActions('<remember>不吃香菜</remember>').actions[0]).toEqual({ type: 'remember', content: '不吃香菜' });
    expect(extractActions('<sticker>蹭蹭</sticker>').actions[0]).toEqual({ type: 'sticker', name: '蹭蹭' });
    expect(extractActions('<nudge/>').actions[0]).toEqual({ type: 'nudge' });
  });
  it('parses relative times', () => {
    const now = new Date(2026, 10, 29, 20, 0);
    expect(parseWhen('明天 8:30', now)).toBe(new Date(2026, 10, 30, 8, 30).getTime());
    expect(parseWhen('晚上9点', now)).toBe(new Date(2026, 10, 29, 21, 0).getTime());
    expect(parseWhen('10分钟后', now)).toBe(now.getTime() + 600000);
    expect(parseWhen('乱写', now)).toBeNull();
  });
});

describe('lrc', () => {
  it('parses multi-tag lines and offset', () => {
    const l = parseLrc('[offset:+500]\n[00:01.00][00:05.50]啦啦\n[00:03.2]嗯');
    expect(l.map((x) => x.text)).toEqual(['啦啦', '嗯', '啦啦']);
    expect(l[0].time).toBeCloseTo(0.5);
    expect(currentLineIndex(l, 3)).toBe(1);
    expect(currentLineIndex(l, 0)).toBe(-1);
  });
  it('guesses artist/title from filename', () => {
    expect(guessFromFilename('Sickick - Mind Games.mp3')).toEqual({ artist: 'Sickick', title: 'Mind Games' });
    expect(guessFromFilename('晴天.flac').title).toBe('晴天');
  });
});

describe('backup validation', () => {
  it('rejects foreign files', () => {
    expect(() => validateBackup({})).toThrow(/不是有效/);
    expect(() => validateBackup({ app: 'muse-chat', version: 99, tables: {} })).toThrow(/更新版本/);
    expect(() => validateBackup({ app: 'muse-chat', version: 1, tables: { messages: [] } })).not.toThrow();
  });
});

describe('memory & formatting helpers', () => {
  it('dedupes facts', () => {
    expect(isDuplicateFact('他不吃香菜。', ['他不吃香菜'])).toBe(true);
    expect(isDuplicateFact('喜欢猫', ['不吃香菜'])).toBe(false);
  });
  it('formats thinking durations like the reference', () => {
    expect(fmtThinkDur(2900)).toBe('2.9s');
    expect(fmtThinkDur(89000)).toBe('1m29s');
  });
  it('period time words', () => {
    expect(periodTime(new Date(2026, 0, 1, 0, 28).getTime())).toBe('凌晨12:28');
    expect(periodTime(new Date(2026, 0, 1, 22, 24).getTime())).toBe('夜晚10:24');
  });
  it('splits thought lines', () => {
    expect(thoughtLines('宝贝说没什么。她情绪好像不太对，回答都短。')).toEqual(['宝贝说没什么。', '她情绪好像不太对，回答都短。']);
  });
  it('typing delay scales with length', () => {
    const r = () => 0.5;
    expect(typingDelay('嗯', 1, r)).toBeLessThan(typingDelay('今天发生了好多事情想跟你说', 1, r));
    expect(typingDelay('很长'.repeat(100), 1, r)).toBeLessThanOrEqual(3200);
  });
  it('detects reasoning models', () => {
    expect(isReasoningModel('deepseek-reasoner')).toBe(true);
    expect(isReasoningModel('deepseek-ai/DeepSeek-R1')).toBe(true);
    expect(isReasoningModel('deepseek-chat')).toBe(false);
    expect(isReasoningModel('gpt-4o-mini')).toBe(false);
  });
  it('extracts json from fenced output', () => {
    expect(extractJson('好的\n```json\n{"facts":["a"],}\n```')).toEqual({ facts: ['a'] });
  });
});

describe('prompt', () => {
  it('builds persona prompt with memories and now playing', () => {
    const p = buildSystemPrompt({
      character: DEFAULT_CHARACTER,
      userName: '忆忆',
      memories: [{ id: '1', characterId: 'muse', kind: 'fact', content: '不吃香菜', createdAt: 0, updatedAt: 0 }],
      nowPlaying: { title: 'Mind Games', artist: 'Sickick', position: 62, duration: 200, lyric: 'mind games' },
      innerThoughts: true,
    });
    expect(p).toContain('不吃香菜');
    expect(p).toContain('Mind Games');
    expect(p).toContain('<think>');
    expect(p).toContain('不是 AI 助手');
  });
  it('maps history roles for group chats', () => {
    const msgs = [
      { id: '1', convId: 'g', senderId: 'me', type: 'text', content: '大家好', createdAt: 1, status: 'read' },
      { id: '2', convId: 'g', senderId: 'a', type: 'text', content: '我是A', createdAt: 2, status: 'sent' },
      { id: '3', convId: 'g', senderId: 'b', type: 'text', content: '我是B', createdAt: 3, status: 'sent' },
    ] as Message[];
    const ctx = buildContext(msgs, 'a', { me: '我', a: 'A', b: 'B' }, { limit: 10, group: true, vision: false, userName: '我' });
    expect(ctx).toEqual([
      { role: 'user', content: '[我]: 大家好' },
      { role: 'assistant', content: '我是A' },
      { role: 'user', content: '[B]: 我是B' },
    ]);
  });
});

/* ---------- v1.1 玻璃材质 ---------- */
import { migrateSettings, resolveGlass } from '../src/store/settings';
import { THEMES, applyTheme } from '../src/themes/themes';

describe('glass material', () => {
  it('migrates v1.0 solid bubbles to glass once', () => {
    expect(migrateSettings({ bubbleStyle: 'solid' }).bubbleStyle).toBe('glass');
    expect(migrateSettings({}).bubbleStyle).toBe('glass');
    expect(migrateSettings({ bubbleStyle: 'outline' }).bubbleStyle).toBe('outline');
    // 迁移过之后用户再选“实心”要保留
    expect(migrateSettings({ bubbleStyle: 'solid', settingsRev: 2 }).bubbleStyle).toBe('solid');
  });

  it('auto glass picks lite on weak devices or without backdrop-filter', () => {
    expect(resolveGlass('auto', { cores: 8, memory: 8, backdrop: true })).toBe('full');
    expect(resolveGlass('auto', { cores: 4, memory: 8, backdrop: true })).toBe('lite');
    expect(resolveGlass('auto', { cores: 8, memory: 2, backdrop: true })).toBe('lite');
    expect(resolveGlass('auto', { cores: 8, backdrop: false })).toBe('lite');
    expect(resolveGlass('off', { cores: 8 })).toBe('off');
    expect(resolveGlass('full', { cores: 2 })).toBe('full');
  });

  it('every theme defines the full glass variable set', () => {
    const need = ['--g-blur', '--g-blur-sm', '--g-sat', '--g-fill', '--g-ai', '--g-me', '--g-strong', '--g-rim-hi', '--g-rim-mid', '--g-rim-lo', '--g-rim-left', '--g-inner', '--g-glow', '--g-shadow', '--g-sheen', '--g-grain', '--g-lite-ai', '--g-lite-me'];
    for (const t of THEMES) {
      applyTheme(t.id);
      const st = document.documentElement.style;
      for (const k of need) expect(st.getPropertyValue(k), `${t.id} ${k}`).not.toBe('');
      expect(st.getPropertyValue('--scene')).not.toBe('');
      if (t.photo) expect(st.getPropertyValue('--scene')).toContain(t.photo);
      expect(document.documentElement.dataset.photo).toBe(String(!!t.photo));
    }
    // 深色主题的边缘光比浅色弱（参考 93173/93174 实测），浅色顶部边缘接近纯白
    applyTheme('night');
    expect(document.documentElement.style.getPropertyValue('--g-rim-hi')).toContain('.44');
    applyTheme('lavender');
    expect(document.documentElement.style.getPropertyValue('--g-rim-hi')).toContain('255,255,255,1');
  });
});
