import { useEffect, useRef } from 'react';

/** 正弦波形（参考 93175 Now Playing），播放时流动 */
export function Wave({ playing, width = 120, height = 30 }: { playing: boolean; width?: number; height?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    const dpr = window.devicePixelRatio || 1;
    c.width = width * dpr;
    c.height = height * dpr;
    const ctx = c.getContext('2d')!;
    let raf = 0;
    let t = 0;
    let amp = playing ? 1 : 0.25;
    const color = getComputedStyle(document.documentElement).getPropertyValue('--text').trim() || '#555';
    const draw = () => {
      const target = playing ? 1 : 0.22;
      amp += (target - amp) * 0.06;
      t += playing ? 0.06 : 0.015;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      for (let k = 0; k < 2; k++) {
        ctx.beginPath();
        ctx.lineWidth = k === 0 ? 1.4 : 0.8;
        ctx.globalAlpha = k === 0 ? 0.8 : 0.35;
        ctx.strokeStyle = color;
        for (let x = 0; x <= width; x += 2) {
          const env = Math.sin((x / width) * Math.PI);
          const y = height / 2 + Math.sin(x * 0.12 + t * (k ? 1.3 : 1) + k) * (height * 0.36) * env * amp;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      // 暂停且波形已平复：停止循环（不再在后台空转）
      if (!playing && Math.abs(amp - target) < 0.004) return;
      raf = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [playing, width, height]);
  return <canvas ref={ref} style={{ width, height, display: 'block' }} />;
}
