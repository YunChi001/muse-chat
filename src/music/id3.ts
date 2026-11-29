/**
 * 极简 ID3v2 解析：读取标题(TIT2)、歌手(TPE1)、封面(APIC)。
 * 失败时返回空对象，调用方用文件名兜底（“歌手 - 歌名.mp3”）。
 */
export interface TagInfo {
  title?: string;
  artist?: string;
  cover?: string;
}

function decodeText(bytes: Uint8Array): string {
  const enc = bytes[0];
  const body = bytes.subarray(1);
  try {
    let s: string;
    if (enc === 1) s = new TextDecoder('utf-16').decode(body);
    else if (enc === 2) s = new TextDecoder('utf-16be').decode(body);
    else if (enc === 3) s = new TextDecoder('utf-8').decode(body);
    else {
      // ISO-8859-1，但国内很多文件其实是 GBK
      try {
        s = new TextDecoder('gbk', { fatal: true }).decode(body);
      } catch {
        s = new TextDecoder('latin1').decode(body);
      }
    }
    return s.replace(/\u0000/g, '').trim();
  } catch {
    return '';
  }
}

export async function readId3(file: Blob): Promise<TagInfo> {
  try {
    const head = new Uint8Array(await file.slice(0, 10).arrayBuffer());
    if (head[0] !== 0x49 || head[1] !== 0x44 || head[2] !== 0x33) return {};
    const ver = head[3];
    const size = ((head[6] & 0x7f) << 21) | ((head[7] & 0x7f) << 14) | ((head[8] & 0x7f) << 7) | (head[9] & 0x7f);
    const buf = new Uint8Array(await file.slice(10, 10 + Math.min(size, 8 * 1024 * 1024)).arrayBuffer());
    const info: TagInfo = {};
    let p = 0;
    while (p + 10 < buf.length) {
      const id = String.fromCharCode(buf[p], buf[p + 1], buf[p + 2], buf[p + 3]);
      if (!/^[A-Z0-9]{4}$/.test(id)) break;
      const fsize =
        ver === 4
          ? ((buf[p + 4] & 0x7f) << 21) | ((buf[p + 5] & 0x7f) << 14) | ((buf[p + 6] & 0x7f) << 7) | (buf[p + 7] & 0x7f)
          : (buf[p + 4] << 24) | (buf[p + 5] << 16) | (buf[p + 6] << 8) | buf[p + 7];
      const data = buf.subarray(p + 10, p + 10 + fsize);
      if (id === 'TIT2') info.title = decodeText(data);
      else if (id === 'TPE1') info.artist = decodeText(data);
      else if (id === 'APIC' && !info.cover) {
        const enc = data[0];
        let i = 1;
        while (i < data.length && data[i] !== 0) i++;
        const mime = new TextDecoder('latin1').decode(data.subarray(1, i)) || 'image/jpeg';
        i += 2; // 0 结尾 + picture type
        // 描述字段
        if (enc === 1 || enc === 2) {
          while (i + 1 < data.length && !(data[i] === 0 && data[i + 1] === 0)) i += 2;
          i += 2;
        } else {
          while (i < data.length && data[i] !== 0) i++;
          i += 1;
        }
        const img = data.subarray(i);
        if (img.length > 100) {
          const blob = new Blob([img], { type: mime.includes('/') ? mime : `image/${mime.toLowerCase()}` });
          info.cover = await new Promise<string>((res) => {
            const r = new FileReader();
            r.onload = () => res(String(r.result));
            r.onerror = () => res('');
            r.readAsDataURL(blob);
          });
        }
      }
      if (fsize <= 0) break;
      p += 10 + fsize;
    }
    return info;
  } catch {
    return {};
  }
}

/** 从文件名推断“歌手 - 歌名” */
export function guessFromFilename(name: string): { title: string; artist: string } {
  const base = name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
  const m = /^(.+?)\s*[-–—]\s*(.+)$/.exec(base);
  if (m) return { artist: m[1].trim(), title: m[2].trim() };
  return { title: base, artist: '未知歌手' };
}
