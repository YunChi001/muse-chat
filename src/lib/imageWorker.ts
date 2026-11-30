/// <reference lib="webworker" />
/**
 * 图片压缩 Worker（v1.3）：createImageBitmap + OffscreenCanvas，在后台线程把大图压到指定边长，
 * 同时生成缩略图，主线程不卡。
 */
interface Req {
  id: number;
  blob: Blob;
  maxSide: number;
  quality: number;
  thumbSide: number;
}

async function scale(bmp: ImageBitmap, side: number, type: string, quality: number): Promise<{ blob: Blob; w: number; h: number }> {
  const k = Math.min(1, side / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k));
  const h = Math.max(1, Math.round(bmp.height * k));
  const cv = new OffscreenCanvas(w, h);
  const ctx = cv.getContext('2d')!;
  ctx.drawImage(bmp, 0, 0, w, h);
  return { blob: await cv.convertToBlob({ type, quality }), w, h };
}

self.onmessage = async (e: MessageEvent<Req>) => {
  const { id, blob, maxSide, quality, thumbSide } = e.data;
  try {
    const bmp = await createImageBitmap(blob);
    const big = Math.max(bmp.width, bmp.height) > maxSide || blob.size > 1.5 * 1024 * 1024;
    const main = big ? await scale(bmp, maxSide, 'image/jpeg', quality) : { blob, w: bmp.width, h: bmp.height };
    const thumb = await scale(bmp, thumbSide, 'image/webp', 0.7);
    bmp.close();
    (self as unknown as Worker).postMessage({ id, ok: true, blob: main.blob, width: main.w, height: main.h, thumb: thumb.blob });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, ok: false, error: String((err as Error)?.message ?? err) });
  }
};
