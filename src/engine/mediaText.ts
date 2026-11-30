/** 媒体消息 → 文字描述（给不支持多模态的模型 / Agent / 列表预览用） */
import type { Attachment, Message } from '../types';

export function formatBytes(n: number): string {
  if (!n || n < 0) return '0 B';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function formatSec(sec = 0): string {
  const s = Math.max(0, Math.round(sec));
  return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s}″`;
}

const KIND_CN: Record<Attachment['kind'], string> = { image: '图片', video: '视频', audio: '语音', file: '文件' };

export function describeAttachment(a: Attachment): string {
  if (a.kind === 'audio') return `[语音 ${formatSec(a.duration)}${a.transcript ? `：${a.transcript}` : ''}]`;
  if (a.kind === 'video') return `[视频 ${a.name}${a.duration ? ` ${formatSec(a.duration)}` : ''}]`;
  if (a.kind === 'image') return `[图片 ${a.name}]`;
  return `[文件 ${a.name}，${formatBytes(a.size)}]`;
}

/** 列表预览 */
export function previewMedia(m: Message): string {
  const atts = m.attachments ?? [];
  if (m.type === 'voice') return `[语音] ${formatSec(atts[0]?.duration)}`;
  if (!atts.length) return m.content;
  const kinds = new Set(atts.map((a) => a.kind));
  if (kinds.size === 1) {
    const k = atts[0].kind;
    if (k === 'file') return `[文件] ${atts[0].name}`;
    return atts.length > 1 ? `[${KIND_CN[k]}] ×${atts.length}` : `[${KIND_CN[k]}]`;
  }
  return `[${atts.length} 个附件]`;
}

/** 给 Agent / 不支持识图的模型看的文字 */
export function describeForAgent(m: Message): string {
  if (m.recalled) return '（撤回了一条消息）';
  const atts = (m.attachments ?? []).map(describeAttachment).join(' ');
  switch (m.type) {
    case 'image':
      return m.content ? `[图片] ${m.content}` : '[发了一张图片]';
    case 'sticker':
      return `[表情] ${m.content}`;
    case 'music':
      return `[分享了正在听的歌：《${m.music?.title ?? ''}》- ${m.music?.artist ?? ''}]`;
    case 'system':
      return `（${m.content}）`;
    case 'media':
    case 'voice':
    case 'file':
      return [atts, m.content && m.type !== 'file' && !(m.attachments ?? []).some((a) => a.name === m.content) ? m.content : ''].filter(Boolean).join(' ');
    default:
      return m.quote ? `（引用「${m.quote.name}：${m.quote.text.slice(0, 40)}」）${m.content}` : m.content;
  }
}
