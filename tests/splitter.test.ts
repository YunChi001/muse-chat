import { splitBubbles, StreamingSplitter, splitLong, cleanBubble } from '../src/engine/bubbleSplitter';

describe('bubble splitter', () => {
  it('splits by newlines and delimiters', () => {
    expect(splitBubbles('没什么\n她情绪好像不太对')).toEqual(['没什么', '她情绪好像不太对']);
    expect(splitBubbles('a|||b[split]c<br>d')).toEqual(['a', 'b', 'c', 'd']);
    expect(splitBubbles('\n\n 你好 \n\n\n')).toEqual(['你好']);
  });
  it('drops [skip] and speaker prefixes', () => {
    expect(splitBubbles('[skip]')).toEqual([]);
    expect(splitBubbles('星瞳：你好\nDawn: hi', { names: ['星瞳', 'Dawn'] })).toEqual(['你好', 'hi']);
  });
  it('keeps code fences intact', () => {
    const r = splitBubbles('看这个\n```js\nconst a = 1;\nconst b = 2;\n```\n好了');
    expect(r).toEqual(['看这个', '```js\nconst a = 1;\nconst b = 2;\n```', '好了']);
  });
  it('splits long lines at sentence ends without breaking kaomoji', () => {
    const s = '今天去了海边，风特别大。我捡到一个贝壳(≧▽≦)！然后又去吃了冰淇淋。';
    const r = splitLong(s, 14);
    expect(r.join('')).toBe(s);
    expect(r.length).toBeGreaterThan(1);
    expect(r.some((x) => x.includes('(≧▽≦)'))).toBe(true);
  });
  it('streams bubbles as soon as a line completes', () => {
    const sp = new StreamingSplitter();
    expect(sp.push('你')).toEqual([]);
    expect(sp.partial).toBe('你');
    expect(sp.push('好\n在')).toEqual(['你好']);
    expect(sp.push('吗')).toEqual([]);
    expect(sp.end()).toEqual(['在吗']);
  });
  it('cleans quotes and bullets', () => {
    expect(cleanBubble('“你好呀”')).toBe('你好呀');
    expect(cleanBubble('- 一条')).toBe('一条');
  });
});
