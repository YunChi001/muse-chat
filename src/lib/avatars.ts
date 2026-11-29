/** 内置 Q 版头像（SVG 程序生成，无需图片资源） */
export interface ChibiSpec {
  bg: string;
  hair: string;
  hairDark: string;
  skin: string;
  eye: string;
  accessory?: 'star' | 'bow' | 'cat' | 'flower' | 'none' | 'glasses';
  long?: boolean;
}

export const AVATAR_PRESETS: Record<string, ChibiSpec> = {
  muse: { bg: '#f9dcea', hair: '#c9b2f0', hairDark: '#a68ad9', skin: '#ffe9df', eye: '#7b62c9', accessory: 'star', long: true },
  user: { bg: '#dbeafe', hair: '#5b6b8c', hairDark: '#424e69', skin: '#ffe6d8', eye: '#3a4560', accessory: 'none' },
  sakura: { bg: '#ffe0ea', hair: '#f5a3bd', hairDark: '#df7f9f', skin: '#fff0e8', eye: '#c25578', accessory: 'flower', long: true },
  mint: { bg: '#d9f5ea', hair: '#86d6bc', hairDark: '#5fb89c', skin: '#fff0e6', eye: '#2f8a73', accessory: 'bow' },
  neko: { bg: '#fdf0d5', hair: '#f2b880', hairDark: '#d99556', skin: '#fff2e8', eye: '#b9733a', accessory: 'cat' },
  night: { bg: '#d8d8f6', hair: '#3b3561', hairDark: '#29244a', skin: '#ffe9df', eye: '#5a7bd9', accessory: 'glasses', long: true },
};

export function chibiSvg(spec: ChibiSpec): string {
  const { bg, hair, hairDark, skin, eye } = spec;
  const acc = (() => {
    switch (spec.accessory) {
      case 'star':
        return `<path d="M70 22 l3 6 6.5 1 -4.7 4.6 1.1 6.5 -5.9-3.1 -5.9 3.1 1.1-6.5 -4.7-4.6 6.5-1z" fill="#ffd86b" stroke="#f3b93f" stroke-width="1"/>`;
      case 'bow':
        return `<path d="M64 24 l10-6 v14z M64 24 l-10-6 v14z" fill="#ff8fab"/><circle cx="64" cy="24" r="3" fill="#ff6f96"/>`;
      case 'cat':
        return `<path d="M26 30 L30 10 L44 24z" fill="${hair}"/><path d="M74 30 L70 10 L56 24z" fill="${hair}"/><path d="M30 26 L32 15 L40 23z M70 26 L68 15 L60 23z" fill="#ffc9c9"/>`;
      case 'flower':
        return `<g transform="translate(70 26)">${[0, 72, 144, 216, 288].map((r) => `<ellipse rx="3.4" ry="5.5" cy="-4.5" fill="#fff" transform="rotate(${r})"/>`).join('')}<circle r="2.6" fill="#ffd166"/></g>`;
      case 'glasses':
        return `<g fill="none" stroke="#4a4466" stroke-width="1.6"><circle cx="40" cy="58" r="7.5"/><circle cx="60" cy="58" r="7.5"/><path d="M47.5 58h5"/></g>`;
      default:
        return '';
    }
  })();
  const longHair = spec.long ? `<path d="M22 50 Q18 82 30 92 L70 92 Q82 82 78 50z" fill="${hairDark}"/>` : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<rect width="100" height="100" fill="${bg}"/>
${longHair}
<circle cx="50" cy="50" r="30" fill="${hairDark}"/>
<ellipse cx="50" cy="58" rx="24" ry="22" fill="${skin}"/>
<path d="M22 54 Q22 22 50 22 Q78 22 78 54 Q72 40 62 38 Q58 46 50 40 Q44 46 36 40 Q28 42 22 54z" fill="${hair}"/>
<ellipse cx="40" cy="59" rx="4.6" ry="6" fill="${eye}"/><ellipse cx="60" cy="59" rx="4.6" ry="6" fill="${eye}"/>
<circle cx="41.6" cy="56.6" r="1.8" fill="#fff"/><circle cx="61.6" cy="56.6" r="1.8" fill="#fff"/>
<ellipse cx="33" cy="67" rx="4.5" ry="2.4" fill="#ffb3c1" opacity=".7"/><ellipse cx="67" cy="67" rx="4.5" ry="2.4" fill="#ffb3c1" opacity=".7"/>
<path d="M46.5 69 Q50 72 53.5 69" stroke="#c0697c" stroke-width="1.6" fill="none" stroke-linecap="round"/>
${acc}
</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const cache = new Map<string, string>();
export function avatarSrc(avatar: string | undefined): string {
  if (!avatar) return avatarSrc('preset:user');
  if (avatar.startsWith('preset:')) {
    const key = avatar.slice(7);
    if (!cache.has(key)) cache.set(key, chibiSvg(AVATAR_PRESETS[key] ?? AVATAR_PRESETS.muse));
    return cache.get(key)!;
  }
  return avatar;
}
