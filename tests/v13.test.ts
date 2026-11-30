import { clampTune, clampTuneValue, DEFAULT_TUNE, deriveGlassVars, edgeWeights, formatTune, scaleAlpha, TUNE_RANGES, type TuneKey } from '../src/glass/tune';
import { coverRect, edgeRims, LumaMap, perceivedLuma, rimForLuma } from '../src/glass/luma';
import { migrateSettings, resolveGlass, useSettings, DEFAULT_SETTINGS } from '../src/store/settings';
import { buildInvitePrompt, genRoomCode, isValidRoomCode, parseInviteLink, inviteLink, parseRelayEvent, relayUrls, splitForRelay, topicIn, topicOut, normalizeBase } from '../src/transport/relay';
import { buildBridgePrompt, splitAgentReply } from '../src/engine/agents';
import { extractActions } from '../src/engine/actions';
import { computeKeyboard } from '../src/lib/keyboard';
import { compressWaveform } from '../src/lib/recorder';
import { describeForAgent, formatBytes, formatSec, previewMedia } from '../src/engine/mediaText';
import { effectiveStatus, statusLine, expiryAt } from '../src/lib/status';
import { isSingleEmoji, matchSticker, builtinStickers } from '../src/lib/stickerPacks';
import { isVisionModel } from '../src/engine/llm';
import { refractScales } from '../src/glass/engine';
import { kindOf, fileIcon } from '../src/lib/media';
import type { Message } from '../src/types';

describe('玻璃参数（clamp）', () => {
  it('clamps each value into its range and snaps to step', () => {
    expect(clampTuneValue('blur', -5)).toBe(0);
    expect(clampTuneValue('blur', 999)).toBe(60);
    expect(clampTuneValue('sat', 10)).toBe(50);
    expect(clampTuneValue('sat', 301)).toBe(300);
    expect(clampTuneValue('rim', 1000)).toBe(300);
    expect(clampTuneValue('rimWidth', 0)).toBe(0.25);
    expect(clampTuneValue('rimWidth', 1.1)).toBe(1);
    expect(clampTuneValue('rimWidth', 0.6)).toBe(0.5);
    expect(clampTuneValue('refract', 400)).toBe(300);
    expect(clampTuneValue('radius', 100)).toBe(48);
    expect(clampTuneValue('tint', 'abc')).toBe(DEFAULT_TUNE.tint);
  });
  it('ranges are wider than v1.2 (blur min 0, rim max 300, line 0.25–4, refraction max 300)', () => {
    expect(TUNE_RANGES.blur[0]).toBe(0);
    expect(TUNE_RANGES.tint[0]).toBe(0);
    expect(TUNE_RANGES.rim[1]).toBe(300);
    expect(TUNE_RANGES.rimWidth.slice(0, 2)).toEqual([0.25, 4]);
    expect(TUNE_RANGES.refract[1]).toBe(300);
  });
  it('repairs a broken / partial save', () => {
    expect(clampTune(null)).toEqual(DEFAULT_TUNE);
    const t = clampTune({ blur: 80, sat: 'x', extra: 1 } as any);
    expect(t.blur).toBe(60);
    expect(t.sat).toBe(DEFAULT_TUNE.sat);
    expect(Object.keys(t).sort()).toEqual(Object.keys(DEFAULT_TUNE).sort());
  });
  it('formats values', () => {
    expect(formatTune('blur', 1)).toBe('1px');
    expect(formatTune('rimWidth', 0.25)).toBe('0.25px');
    expect(formatTune('sat', 215)).toBe('215%');
  });
  it('scales rgba alpha inside colours and gradients', () => {
    expect(scaleAlpha('rgba(255,255,255,.5)', 2)).toBe('rgba(255,255,255,1)');
    expect(scaleAlpha('linear-gradient(90deg, rgba(1,2,3,0.4), rgba(4,5,6,.2))', 0.5)).toBe('linear-gradient(90deg, rgba(1,2,3,0.2), rgba(4,5,6,0.1))');
  });
  it('derives css variables from tune', () => {
    const theme = { '--g-blur': '20px', '--g-fill': 'rgba(255,255,255,.46)', '--g-strong': 'rgba(255,255,255,.72)', '--g-rim-hi': 'rgba(255,255,255,1)', '--g-rim-mid': 'rgba(255,255,255,.62)', '--g-rim-w': '1px', '--g-sheen': 'linear-gradient(168deg, rgba(255,255,255,.4) 0%, rgba(255,255,255,0) 60%)' };
    const v = deriveGlassVars(theme, { ...DEFAULT_TUNE, blur: 40, tint: 0, rim: 300, rimWidth: 2, radius: 12 }, { dark: false, customBg: false, bgDark: false });
    expect(v['--g-blur']).toBe('40.0px');
    expect(v['--g-fill']).toBe('rgba(255,255,255,0)');
    expect(v['--g-rim-mid']).toBe('rgba(255,255,255,1)');
    expect(v['--g-rim-w']).toBe('2.00px');
    expect(v['--g-radius']).toBe('12px');
    expect(v['--g-rim-glow']).not.toContain('transparent');
    // 像素主题自带 3px 模糊：按比例缩放
    const px = deriveGlassVars({ ...theme, '--g-blur': '3px' }, { ...DEFAULT_TUNE, blur: 20 }, { dark: true, customBg: false, bgDark: true });
    expect(px['--g-blur']).toBe('3.0px');
  });
  it('light from the top-left lights the top edge most and the bottom least', () => {
    const w = edgeWeights(330);
    expect(w.t).toBeGreaterThan(w.l);
    expect(w.l).toBeGreaterThan(w.r);
    expect(w.r).toBeGreaterThan(w.b);
  });
});

describe('设置 store', () => {
  it('migrates v1.2 custom wallpaper to global background and clamps tune', () => {
    const m = migrateSettings({ settingsRev: 2, bgImage: 'data:image/png;base64,xx', glassTune: { blur: 200 } as any, musicIsland: true } as any);
    expect(m.bgId).toBe('custom');
    expect(m.settingsRev).toBe(3);
    expect(m.glassTune!.blur).toBe(60);
    expect((m as any).musicIsland).toBeUndefined();
  });
  it('defaults: frosted, adaptive rim on, refraction off, follow theme background', () => {
    expect(DEFAULT_SETTINGS.glassTune.blur).toBeGreaterThanOrEqual(24);
    expect(DEFAULT_SETTINGS.glassTune.grain).toBeGreaterThan(0);
    expect(DEFAULT_SETTINGS.rimAdaptive).toBe(true);
    expect(DEFAULT_SETTINGS.glassTune.refract).toBe(0);
    expect(DEFAULT_SETTINGS.bgId).toBe('');
    expect(DEFAULT_SETTINGS.relayBase).toBe('https://ntfy.sh');
  });
  it('set() clamps glassTune', () => {
    useSettings.getState().set({ glassTune: { ...DEFAULT_TUNE, rim: 9999, blur: -3 } });
    expect(useSettings.getState().glassTune.rim).toBe(300);
    expect(useSettings.getState().glassTune.blur).toBe(0);
  });
  it('auto glass is lite on Android WebView', () => {
    expect(resolveGlass('auto', { android: true, cores: 8, memory: 8, backdrop: true })).toBe('lite');
    expect(resolveGlass('auto', { cores: 8, memory: 8, backdrop: true })).toBe('full');
    expect(resolveGlass('full', { android: true })).toBe('full');
  });
});

describe('亮度图 / 自适应边光', () => {
  it('perceived luma', () => {
    expect(perceivedLuma(0, 0, 0)).toBe(0);
    expect(perceivedLuma(255, 255, 255)).toBeCloseTo(1, 5);
  });
  it('bright rim over dark, subtle dark rim over bright', () => {
    const dark = rimForLuma(0.05, [10, 20, 40]);
    const mid = rimForLuma(0.5, [120, 120, 120]);
    const bright = rimForLuma(0.95, [250, 250, 250]);
    expect(dark.a).toBeGreaterThan(0.9);
    expect(dark.r).toBeGreaterThan(200);
    expect(mid.a).toBeLessThan(dark.a);
    expect(bright.r).toBeLessThan(100); // 深色反差边光
    expect(bright.a).toBeLessThan(0.4);
    expect(rimForLuma(0.05, [0, 0, 0], 3).a).toBe(1); // 强度 300% 夹到 1
    expect(rimForLuma(0.05, [0, 0, 0], 0).a).toBe(0);
  });
  it('tints toward local hue', () => {
    const c = rimForLuma(0.2, [0, 200, 120], 1, 0.5);
    expect(c.g).toBeGreaterThan(c.r);
  });
  it('samples edges of an element from a half-dark / half-bright map', () => {
    const W = 8, H = 8;
    const px = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) px.set(y < H / 2 ? [5, 5, 20, 255] : [250, 250, 250, 255], (y * W + x) * 4);
    const map = new LumaMap(W, H, px);
    expect(map.sample(0.5, 0.1)).toBeLessThan(0.1);
    expect(map.sample(0.5, 0.9)).toBeGreaterThan(0.9);
    const e = edgeRims(map, { left: 50, top: 100, width: 200, height: 400 }, 400, 800, 1, 330);
    expect(e.t.r).toBeGreaterThan(200); // 顶部压在暗处：白色亮边
    expect(e.b.r).toBeLessThan(100); // 底部压在亮处：深色反差边
    expect(e.t.a).toBeGreaterThan(e.b.a);
  });
  it('cover mapping keeps aspect', () => {
    const r = coverRect(720, 1607, 400, 800);
    expect(r.sw / r.sh).toBeCloseTo(400 / 800, 5);
    expect(r.sx).toBeGreaterThanOrEqual(0);
  });
  it('refraction scale follows the slider', () => {
    expect(refractScales(0)).toEqual({ lens: 0, noise: 0 });
    expect(refractScales(300).lens).toBeGreaterThan(refractScales(100).lens);
  });
});

describe('Agent 邀请 / 中继', () => {
  it('generates random room codes', () => {
    const a = genRoomCode();
    const b = genRoomCode();
    expect(a).toHaveLength(16);
    expect(isValidRoomCode(a)).toBe(true);
    expect(a).not.toBe(b);
    expect(genRoomCode(8, (n) => new Uint8Array(n))).toBe('aaaaaaaa');
    expect(isValidRoomCode('AB')).toBe(false);
  });
  it('separate in/out topics and urls', () => {
    expect(topicIn('abc')).toBe('muse-abc-in');
    expect(topicOut('abc')).toBe('muse-abc-out');
    const u = relayUrls('ntfy.sh/', 'abc12345');
    expect(u.publishOut).toBe('https://ntfy.sh/muse-abc12345-out');
    expect(u.pollIn).toBe('https://ntfy.sh/muse-abc12345-in/json?poll=1&since=all');
    expect(normalizeBase('https://my.relay/')).toBe('https://my.relay');
  });
  it('builds a Chinese invite prompt with GET/POST instructions', () => {
    const p = buildInvitePrompt({ base: 'https://ntfy.sh', code: 'r00mcode', agentName: 'Muse', userName: '星眠' });
    expect(p).toContain('POST https://ntfy.sh/muse-r00mcode-out');
    expect(p).toContain('GET https://ntfy.sh/muse-r00mcode-in/json?poll=1&since=');
    expect(p).toContain('<think>');
    expect(p).toContain('星眠');
    expect(p).toContain('不需要任何 API Key');
  });
  it('invite links round-trip', () => {
    const l = inviteLink('https://ntfy.sh', 'abcdefgh23', 'Muse');
    expect(parseInviteLink(l)).toEqual({ room: 'abcdefgh23', base: 'https://ntfy.sh', name: 'Muse' });
    expect(parseInviteLink('https://x')).toBeNull();
  });
  it('parses ntfy events', () => {
    expect(parseRelayEvent('{"id":"a1","time":1700000000,"event":"message","message":"你好"}')).toEqual({ id: 'a1', time: 1700000000000, text: '你好', title: undefined, attachment: undefined });
    expect(parseRelayEvent('{"id":"k","event":"keepalive"}')).toBeNull();
    expect(parseRelayEvent('not json')).toBeNull();
    const f = parseRelayEvent({ id: 'f', time: 1, event: 'message', message: 'You received a file: a.png', attachment: { name: 'a.png', url: 'https://x/a.png', type: 'image/png' } });
    expect(f?.text).toBe('');
    expect(f?.attachment?.url).toBe('https://x/a.png');
  });
  it('splits long text under the relay byte limit', () => {
    const parts = splitForRelay('啊'.repeat(3000), 3800);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.join('')).toBe('啊'.repeat(3000));
    for (const p of parts) expect(new TextEncoder().encode(p).length).toBeLessThanOrEqual(3800);
  });
  it('splits an agent reply into think + bubbles', () => {
    const r = splitAgentReply('<think>她好像有点累</think>还在吗\n今天考得怎么样\n\n别熬夜哦');
    expect(r.thought).toBe('她好像有点累');
    expect(r.bubbles).toEqual(['还在吗', '今天考得怎么样', '别熬夜哦']);
  });
  it('builds a manual bridge prompt', () => {
    const p = buildBridgePrompt({ agentName: 'Muse', userName: '星眠', persona: '温柔', history: [{ who: '星眠', text: '在吗' }] });
    expect(p).toContain('星眠：在吗');
    expect(p).toContain('<think>');
    expect(p).toContain('温柔');
  });
  it('AI can change its own status via tag', () => {
    const r = extractActions('好困<status emoji="😴" minutes="30">去睡了</status>');
    expect(r.text).toBe('好困');
    expect(r.actions[0]).toEqual({ type: 'status', text: '去睡了', emoji: '😴', minutes: 30 });
  });
});

describe('键盘 / 录音 / 媒体 / 状态 / 表情', () => {
  it('keyboard: overlay vs resized webview', () => {
    // WebView 已被收缩（adjustResize）：键盘打开但不需要额外让位
    expect(computeKeyboard({ innerH: 560, vvH: 560, vvTop: 0, baseline: 914, focused: true, coarse: true, native: false })).toEqual({ open: true, kb: 0 });
    // 键盘悬浮覆盖：让出被遮挡的高度
    expect(computeKeyboard({ innerH: 914, vvH: 584, vvTop: 0, baseline: 914, focused: true, coarse: true, native: false })).toEqual({ open: true, kb: 330 });
    expect(computeKeyboard({ innerH: 914, vvH: 914, vvTop: 0, baseline: 914, focused: false, coarse: true, native: false }).open).toBe(false);
  });
  it('waveform compression', () => {
    const w = compressWaveform([0, 0.5, 1, 0.25], 4);
    expect(w).toHaveLength(4);
    expect(Math.max(...w)).toBe(1);
    expect(compressWaveform([], 8)).toHaveLength(8);
  });
  it('media text', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
    expect(formatSec(5)).toBe('5″');
    expect(formatSec(75)).toBe('1:15');
    const m = (p: Partial<Message>) => ({ id: 'x', convId: 'c', senderId: 'me', type: 'media', content: '', createdAt: 0, status: 'sent', ...p }) as Message;
    expect(previewMedia(m({ attachments: [{ id: 'a', kind: 'image', name: 'a.jpg', mime: 'image/jpeg', size: 1 }, { id: 'b', kind: 'image', name: 'b.jpg', mime: 'image/jpeg', size: 1 }] }))).toBe('[图片] ×2');
    expect(previewMedia(m({ type: 'voice', attachments: [{ id: 'a', kind: 'audio', name: 'v', mime: 'audio/webm', size: 1, duration: 4 }] }))).toBe('[语音] 4″');
    expect(describeForAgent(m({ type: 'file', content: 'r.pdf', attachments: [{ id: 'a', kind: 'file', name: 'r.pdf', mime: 'application/pdf', size: 2048 }] }))).toBe('[文件 r.pdf，2.0 KB]');
    expect(describeForAgent(m({ type: 'voice', attachments: [{ id: 'a', kind: 'audio', name: 'v', mime: 'audio/webm', size: 1, duration: 3, transcript: '早点睡' }] }))).toContain('早点睡');
    expect(describeForAgent(m({ type: 'text', content: 'hi', recalled: true }))).toContain('撤回');
  });
  it('kind / icon by type', () => {
    expect(kindOf('image/gif')).toBe('image');
    expect(kindOf('', 'clip.MOV')).toBe('video');
    expect(kindOf('application/zip', 'a.zip')).toBe('file');
    expect(fileIcon('report.pdf').label).toBe('PDF');
  });
  it('status expiry', () => {
    const now = 1_000_000;
    expect(effectiveStatus({ kind: 'busy', until: now - 1 }, now)).toBeUndefined();
    expect(statusLine({ kind: 'music' }, now)).toBe('🎧 听歌中');
    expect(statusLine({ kind: 'custom', emoji: '📚', text: '在图书馆' }, now)).toBe('📚 在图书馆');
    expect(expiryAt(30, new Date(now))).toBe(now + 1800000);
  });
  it('emoji / stickers / vision', () => {
    expect(isSingleEmoji('🥰')).toBe(true);
    expect(isSingleEmoji('❤️')).toBe(true);
    expect(isSingleEmoji('好的🥰')).toBe(false);
    const st = builtinStickers();
    expect(st.length).toBeGreaterThanOrEqual(12);
    expect(st.every((s) => s.image.startsWith('data:image/svg+xml'))).toBe(true);
    expect(st.filter((s) => matchSticker(s, '晚安')).length).toBe(1);
    expect(isVisionModel('gpt-4o-mini')).toBe(true);
    expect(isVisionModel('qwen-vl-plus')).toBe(true);
    expect(isVisionModel('glm-4v-flash')).toBe(true);
    expect(isVisionModel('deepseek-chat')).toBe(false);
  });
});

void ({} as TuneKey);
