import { describe, expect, it } from 'vitest';
import { actionArgs, extractActions, TOOL_LABELS, TOOL_NAMES } from '../src/engine/actions';

describe('tool call log', () => {
  it('maps every action to a tool name and a Chinese label', () => {
    for (const k of ['remind', 'remember', 'sticker', 'nudge'] as const) {
      expect(TOOL_NAMES[k]).toMatch(/^[a-z_]+$/);
      expect(TOOL_LABELS[k].length).toBeGreaterThan(0);
    }
  });
  it('serialises action arguments as JSON', () => {
    const { actions } = extractActions('好<remind at="2026-12-01 07:00">起床</remind><remember>她不吃香菜</remember><nudge/>', new Date(2026, 10, 30, 1, 0));
    expect(actions.map((a) => a.type)).toEqual(['remind', 'remember', 'nudge']);
    const r = JSON.parse(actionArgs(actions[0]));
    expect(r.title).toBe('起床');
    expect(new Date(r.at).getHours()).toBe(7);
    expect(JSON.parse(actionArgs(actions[1]))).toEqual({ content: '她不吃香菜' });
    expect(actionArgs(actions[2])).toBe('{}');
  });
});
