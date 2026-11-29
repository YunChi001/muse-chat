import { db } from '../db';
import { uid } from '../lib/util';
import { chibiSvg, AVATAR_PRESETS } from '../lib/avatars';

/**
 * 内置示例曲《Starlight Lullaby》：运行时用代码合成的 lo-fi 小曲（无版权问题），
 * 带 LRC 歌词，用来体验“一起听”和歌词滚动。
 */
const SR = 22050;
const BPM = 76;
const BEAT = 60 / BPM;
// I–vi–IV–V（C 大调）
const CHORDS = [
  [60, 64, 67, 71],
  [57, 60, 64, 67],
  [53, 57, 60, 64],
  [55, 59, 62, 65],
];
const MELODY = [72, 71, 67, 64, 69, 67, 64, 60, 65, 64, 60, 57, 67, 65, 62, 59];
const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

export function synthDemo(seconds = 48): Blob {
  const N = Math.floor(SR * seconds);
  const buf = new Float32Array(N);
  const bars = Math.ceil(seconds / (BEAT * 4));
  for (let bar = 0; bar < bars; bar++) {
    const chord = CHORDS[bar % 4];
    const t0 = bar * BEAT * 4;
    // 柔和的和弦垫
    for (const n of chord) {
      const f = midi(n - 12);
      const s0 = Math.floor(t0 * SR), len = Math.floor(BEAT * 4 * SR);
      for (let i = 0; i < len && s0 + i < N; i++) {
        const t = i / SR;
        const env = Math.min(1, t * 3) * Math.max(0, 1 - t / (BEAT * 4.2));
        buf[s0 + i] += 0.035 * env * (Math.sin(2 * Math.PI * f * t) + 0.3 * Math.sin(4 * Math.PI * f * t));
      }
    }
    // 琶音旋律（八分音符）
    for (let k = 0; k < 8; k++) {
      const n = bar >= 2 ? MELODY[(bar * 4 + k) % MELODY.length] : chord[k % 4] + 12;
      const f = midi(n);
      const s0 = Math.floor((t0 + k * BEAT * 0.5) * SR), len = Math.floor(BEAT * 1.2 * SR);
      for (let i = 0; i < len && s0 + i < N; i++) {
        const t = i / SR;
        const env = Math.exp(-t * 3.2) * Math.min(1, t * 200);
        buf[s0 + i] += 0.09 * env * (Math.sin(2 * Math.PI * f * t) + 0.25 * Math.sin(6 * Math.PI * f * t) * Math.exp(-t * 6));
      }
    }
    // 轻鼓点
    for (let k = 0; k < 4; k++) {
      const s0 = Math.floor((t0 + k * BEAT) * SR);
      for (let i = 0; i < SR * 0.25 && s0 + i < N; i++) {
        const t = i / SR;
        const kick = k % 2 === 0 ? Math.sin(2 * Math.PI * (55 + 80 * Math.exp(-t * 30)) * t) * Math.exp(-t * 14) * 0.18 : 0;
        const hat = (Math.random() * 2 - 1) * Math.exp(-t * 60) * 0.025;
        buf[s0 + i] += kick + hat;
      }
    }
  }
  // 简单混响 + 淡入淡出 + 黑胶底噪
  const d = Math.floor(SR * 0.23);
  for (let i = d; i < N; i++) buf[i] += buf[i - d] * 0.28;
  for (let i = 0; i < N; i++) {
    const fade = Math.min(1, i / (SR * 1.5), (N - i) / (SR * 3));
    buf[i] = Math.max(-1, Math.min(1, buf[i] * fade + (Math.random() - 0.5) * 0.004));
  }
  // 写 WAV
  const out = new DataView(new ArrayBuffer(44 + N * 2));
  const w = (o: number, s: string) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); out.setUint32(4, 36 + N * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, SR, true); out.setUint32(28, SR * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
  w(36, 'data'); out.setUint32(40, N * 2, true);
  for (let i = 0; i < N; i++) out.setInt16(44 + i * 2, buf[i] * 32767, true);
  return new Blob([out.buffer], { type: 'audio/wav' });
}

export const DEMO_LRC = `[00:00.50]♪ Starlight Lullaby
[00:04.00]Close your eyes, the city's breathing slow
[00:08.20]Streetlights hum a song we used to know
[00:12.60]I'm in the dark and you're my light
[00:16.80]Glowing softly through the night
[00:21.00]Don't stop the motion, stay a while
[00:25.20]Every star is borrowing your smile
[00:29.40]We're infinity, deep like oceans
[00:33.60]Cause we're fireflies in slow motion
[00:37.80]Listen, can you hear me humming
[00:42.00]Goodnight, tomorrow's coming ✧`;

export async function addDemoTrack(): Promise<string> {
  const exist = await db.tracks.filter((t) => t.title === 'Starlight Lullaby').first();
  if (exist) return exist.id;
  const id = uid('tr_');
  await db.tracks.put({
    id,
    title: 'Starlight Lullaby',
    artist: 'Muse',
    source: 'local',
    blob: synthDemo(),
    lrc: DEMO_LRC,
    cover: chibiSvg({ ...AVATAR_PRESETS.night, bg: '#2b2848' }),
    addedAt: Date.now(),
  });
  return id;
}
