/**
 * 媒体（v1.3）：导入 / 压缩 / 缩略图 / 存取 / 打开 / 保存。
 * 二进制存 IndexedDB（db.media），消息只带元数据和 ≤320px 缩略图。
 */
import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { db } from '../db';
import type { Attachment } from '../types';
import { fileToDataURL, uid } from './util';

export const MAX_FILE = 200 * 1024 * 1024;

export function kindOf(mime: string, name = ''): Attachment['kind'] {
  if (/^image\//.test(mime) || /\.(png|jpe?g|gif|webp|bmp|heic|avif)$/i.test(name)) return 'image';
  if (/^video\//.test(mime) || /\.(mp4|mov|webm|mkv|3gp)$/i.test(name)) return 'video';
  if (/^audio\//.test(mime) || /\.(mp3|m4a|aac|wav|ogg|opus|flac|amr)$/i.test(name)) return 'audio';
  return 'file';
}

/** 文件图标（按扩展名） */
export function fileIcon(name: string): { label: string; color: string } {
  const ext = (name.split('.').pop() ?? '').toLowerCase();
  if (['pdf'].includes(ext)) return { label: 'PDF', color: '#e5546f' };
  if (['doc', 'docx', 'pages', 'rtf'].includes(ext)) return { label: 'DOC', color: '#3b7ddd' };
  if (['xls', 'xlsx', 'csv', 'numbers'].includes(ext)) return { label: 'XLS', color: '#21a366' };
  if (['ppt', 'pptx', 'key'].includes(ext)) return { label: 'PPT', color: '#e8743b' };
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return { label: 'ZIP', color: '#8e7cc3' };
  if (['txt', 'md', 'log', 'json'].includes(ext)) return { label: 'TXT', color: '#7a8a99' };
  if (['apk'].includes(ext)) return { label: 'APK', color: '#3ddc84' };
  if (['mp3', 'm4a', 'wav', 'flac', 'ogg', 'aac'].includes(ext)) return { label: '♪', color: '#d46fa8' };
  if (['mp4', 'mov', 'mkv', 'webm'].includes(ext)) return { label: '▶', color: '#5a6be0' };
  return { label: (ext || 'FILE').slice(0, 4).toUpperCase(), color: '#9a91c6' };
}

/* ---------------- 图片压缩（Worker） ---------------- */

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, (r: any) => void>();

function getWorker(): Worker | null {
  if (worker) return worker;
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return null;
  try {
    worker = new Worker(new URL('./imageWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      const cb = pending.get(e.data.id);
      pending.delete(e.data.id);
      cb?.(e.data);
    };
    return worker;
  } catch {
    return null;
  }
}

export async function compressImage(blob: Blob, maxSide = 2048, quality = 0.85): Promise<{ blob: Blob; width: number; height: number; thumb: string }> {
  const w = getWorker();
  if (w) {
    const r = await new Promise<any>((res) => {
      const id = ++seq;
      pending.set(id, res);
      w.postMessage({ id, blob, maxSide, quality, thumbSide: 320 });
    });
    if (r.ok) return { blob: r.blob, width: r.width, height: r.height, thumb: await fileToDataURL(r.thumb) };
  }
  // 回退：主线程 canvas
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const draw = (side: number) => {
      const k = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * k));
      c.height = Math.max(1, Math.round(img.naturalHeight * k));
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      return c;
    };
    const big = Math.max(img.naturalWidth, img.naturalHeight) > maxSide || blob.size > 1.5 * 1024 * 1024;
    let out = blob;
    if (big) {
      const c = draw(maxSide);
      out = await new Promise<Blob>((res) => c.toBlob((b) => res(b ?? blob), 'image/jpeg', quality));
    }
    return { blob: out, width: img.naturalWidth, height: img.naturalHeight, thumb: draw(320).toDataURL('image/webp', 0.7) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function videoMeta(blob: Blob): Promise<{ duration: number; thumb?: string; width?: number; height?: number }> {
  return new Promise((res) => {
    const url = URL.createObjectURL(blob);
    const v = document.createElement('video');
    v.muted = true;
    v.preload = 'metadata';
    v.playsInline = true;
    let done = false;
    const finish = (r: { duration: number; thumb?: string; width?: number; height?: number }) => {
      if (done) return;
      done = true;
      URL.revokeObjectURL(url);
      res(r);
    };
    v.onloadedmetadata = () => {
      v.currentTime = Math.min(0.5, (v.duration || 1) / 3);
    };
    v.onseeked = () => {
      try {
        const k = Math.min(1, 320 / Math.max(v.videoWidth, v.videoHeight));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(v.videoWidth * k));
        c.height = Math.max(1, Math.round(v.videoHeight * k));
        c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
        finish({ duration: v.duration, thumb: c.toDataURL('image/webp', 0.7), width: v.videoWidth, height: v.videoHeight });
      } catch {
        finish({ duration: v.duration });
      }
    };
    v.onerror = () => finish({ duration: 0 });
    setTimeout(() => finish({ duration: isFinite(v.duration) ? v.duration : 0 }), 4000);
    v.src = url;
  });
}

function audioDuration(blob: Blob): Promise<number> {
  return new Promise((res) => {
    const url = URL.createObjectURL(blob);
    const a = new Audio();
    a.preload = 'metadata';
    a.onloadedmetadata = () => {
      URL.revokeObjectURL(url);
      res(isFinite(a.duration) ? a.duration : 0);
    };
    a.onerror = () => res(0);
    setTimeout(() => res(0), 3000);
    a.src = url;
  });
}

/** 导入一个本地文件 → 存库 → 附件元数据 */
export async function ingestFile(file: File | Blob, nameHint?: string, extra: Partial<Attachment> = {}): Promise<Attachment> {
  const name = (file as File).name || nameHint || 'file';
  const mime = file.type || 'application/octet-stream';
  if (file.size > MAX_FILE) throw new Error(`文件太大（上限 ${MAX_FILE / 1024 / 1024}MB）`);
  const kind = extra.kind ?? kindOf(mime, name);
  let blob: Blob = file;
  const att: Attachment = { id: uid('a_'), kind, name, mime, size: file.size, ...extra };
  if (kind === 'image') {
    if (/gif|svg/.test(mime)) {
      // 动图 / 矢量保持原样，只做缩略图
      const t = await compressImage(file, 99999).catch(() => null);
      if (t) Object.assign(att, { width: t.width, height: t.height, thumb: t.thumb });
    } else {
      const r = await compressImage(file);
      blob = r.blob;
      Object.assign(att, { width: r.width, height: r.height, thumb: r.thumb, size: r.blob.size, mime: r.blob.type || mime });
    }
  } else if (kind === 'video') {
    Object.assign(att, await videoMeta(file));
  } else if (kind === 'audio' && !att.duration) {
    att.duration = await audioDuration(file);
  }
  const mediaId = uid('md_');
  await db.media.put({ id: mediaId, blob, mime: att.mime, name, size: blob.size, createdAt: Date.now() });
  att.mediaId = mediaId;
  return att;
}

/* ---------------- 读取（对象 URL 缓存） ---------------- */

const urlCache = new Map<string, string>();

export async function mediaUrl(a: Attachment): Promise<string | null> {
  if (a.url) return a.url;
  if (!a.mediaId) return a.thumb ?? null;
  const hit = urlCache.get(a.mediaId);
  if (hit) return hit;
  const row = await db.media.get(a.mediaId);
  if (!row) return a.thumb ?? null;
  const u = URL.createObjectURL(row.blob);
  urlCache.set(a.mediaId, u);
  return u;
}

/** React：附件的可播放/可显示地址（懒加载：enabled=false 时不读库） */
export function useMediaUrl(a: Attachment | undefined, enabled = true): string | null {
  const [u, setU] = useState<string | null>(() => (a?.mediaId && urlCache.get(a.mediaId)) || a?.url || null);
  useEffect(() => {
    if (!a || !enabled) return;
    let alive = true;
    void mediaUrl(a).then((x) => alive && setU(x));
    return () => {
      alive = false;
    };
  }, [a?.mediaId, a?.url, enabled]);
  return u;
}

export async function mediaBlob(a: Attachment): Promise<Blob | null> {
  if (a.mediaId) return (await db.media.get(a.mediaId))?.blob ?? null;
  if (a.url) {
    try {
      return await (await fetch(a.url)).blob();
    } catch {
      return null;
    }
  }
  return null;
}

/* ---------------- 打开 / 保存 ---------------- */

async function writeNative(blob: Blob, name: string, dir: 'cache' | 'documents') {
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  const data = (await fileToDataURL(blob)).split(',')[1];
  const path = `MuseChat/${Date.now()}-${name.replace(/[\\/:*?"<>|]/g, '_')}`;
  const r = await Filesystem.writeFile({ path, data, directory: dir === 'cache' ? Directory.Cache : Directory.Documents, recursive: true });
  return r.uri;
}

/** 用系统分享/打开（原生）或下载（网页） */
export async function openAttachment(a: Attachment) {
  const blob = await mediaBlob(a);
  if (!blob) throw new Error('文件已不在本机');
  if (Capacitor.isNativePlatform()) {
    const uri = await writeNative(blob, a.name, 'cache');
    const { Share } = await import('@capacitor/share');
    await Share.share({ title: a.name, files: [uri], dialogTitle: '用其他应用打开' });
    return;
  }
  downloadBlob(blob, a.name);
}

export async function saveAttachment(a: Attachment): Promise<string> {
  const blob = await mediaBlob(a);
  if (!blob) throw new Error('文件已不在本机');
  if (Capacitor.isNativePlatform()) {
    await writeNative(blob, a.name, 'documents');
    return '已保存到 文档/MuseChat';
  }
  downloadBlob(blob, a.name);
  return '已下载';
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const el = document.createElement('a');
  el.href = url;
  el.download = name;
  document.body.appendChild(el);
  el.click();
  el.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** 联机 / 中继：小于阈值的附件内联为 dataURL，否则只给占位描述 */
export const INLINE_LIMIT = 256 * 1024;
export async function inlineForTransport(a: Attachment): Promise<{ dataUrl?: string; placeholder?: string }> {
  if (a.url) return {};
  if (a.size > INLINE_LIMIT) return { placeholder: `[${a.name}，${Math.round(a.size / 1024)}KB，文件过大未随消息发送]` };
  const blob = await mediaBlob(a);
  return blob ? { dataUrl: await fileToDataURL(blob) } : { placeholder: `[${a.name}]` };
}
