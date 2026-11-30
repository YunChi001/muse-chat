/** 按住说话录音（v1.3）：MediaRecorder + AnalyserNode 采样波形 */

/** 把采样序列压成 n 个 0–1 的柱子（单测用） */
export function compressWaveform(samples: number[], n = 48): number[] {
  if (!samples.length) return new Array(n).fill(0.08);
  const out: number[] = [];
  const step = samples.length / n;
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * step), b = Math.max(a + 1, Math.floor((i + 1) * step));
    let m = 0;
    for (let j = a; j < b && j < samples.length; j++) m = Math.max(m, samples[j]);
    out.push(m);
  }
  const peak = Math.max(0.05, ...out);
  return out.map((v) => +Math.max(0.08, Math.min(1, v / peak)).toFixed(2));
}

export interface Recording {
  blob: Blob;
  duration: number;
  waveform: number[];
  mime: string;
}

export class VoiceRecorder {
  private rec: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private started = 0;
  samples: number[] = [];
  /** 实时音量 0–1（UI 波形用） */
  level = 0;

  static supported() {
    return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';
  }

  async start() {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    const mime = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm'].find((m) => MediaRecorder.isTypeSupported?.(m)) ?? '';
    this.rec = new MediaRecorder(this.stream, mime ? { mimeType: mime } : undefined);
    this.chunks = [];
    this.rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    this.rec.start(250);
    this.started = performance.now();
    try {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      this.ctx = new AC();
      const src = this.ctx.createMediaStreamSource(this.stream);
      const an = this.ctx.createAnalyser();
      an.fftSize = 512;
      src.connect(an);
      const buf = new Uint8Array(an.fftSize);
      this.timer = setInterval(() => {
        an.getByteTimeDomainData(buf);
        let peak = 0;
        for (const v of buf) peak = Math.max(peak, Math.abs(v - 128) / 128);
        this.level = peak;
        this.samples.push(peak);
      }, 80);
    } catch {
      /* 没有 AudioContext 也能录，只是没有波形 */
    }
  }

  elapsed() {
    return this.started ? (performance.now() - this.started) / 1000 : 0;
  }

  private cleanup() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
  }

  cancel() {
    try {
      this.rec?.stop();
    } catch {
      /* ignore */
    }
    this.cleanup();
  }

  stop(): Promise<Recording> {
    return new Promise((res, rej) => {
      const rec = this.rec;
      if (!rec) return rej(new Error('没有在录音'));
      const duration = this.elapsed();
      rec.onstop = () => {
        this.cleanup();
        const mime = rec.mimeType || 'audio/webm';
        res({ blob: new Blob(this.chunks, { type: mime }), duration, waveform: compressWaveform(this.samples), mime });
      };
      rec.stop();
    });
  }
}
