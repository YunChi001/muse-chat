import type { SVGProps } from 'react';

type P = SVGProps<SVGSVGElement>;
const S = (props: P & { children: React.ReactNode }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" {...props} />
);

export const IBack = (p: P) => <S {...p}><path d="M15 5l-7 7 7 7" /></S>;
export const IClose = (p: P) => <S {...p}><path d="M6 6l12 12M18 6L6 18" /></S>;
export const IPlus = (p: P) => <S {...p}><path d="M12 5v14M5 12h14" /></S>;
export const ISend = (p: P) => <S {...p}><path d="M12 19V6M6 11.5L12 5.5l6 6" strokeWidth={2} /></S>;
export const IMore = (p: P) => <S {...p}><circle cx="5" cy="12" r="1.2" fill="currentColor" /><circle cx="12" cy="12" r="1.2" fill="currentColor" /><circle cx="19" cy="12" r="1.2" fill="currentColor" /></S>;
export const IMenu = (p: P) => <S {...p}><path d="M4 7h16M4 12h16M4 17h16" /></S>;
export const IStar = (p: P) => <S {...p}><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.8z" /></S>;
/** 云朵小脸（参考图左上角按钮） */
export const ICloudFace = (p: P) => (
  <S {...p}>
    <path d="M7 18h10.2a3.8 3.8 0 0 0 .4-7.6A5.6 5.6 0 0 0 6.9 9.3 4.4 4.4 0 0 0 7 18z" />
    <circle cx="10" cy="14" r=".7" fill="currentColor" />
    <circle cx="14" cy="14" r=".7" fill="currentColor" />
    <path d="M11.2 15.6c.5.4 1.1.4 1.6 0" />
  </S>
);
export const ICloudRain = (p: P) => (
  <S {...p}>
    <path d="M7 15h10.2a3.8 3.8 0 0 0 .4-7.6A5.6 5.6 0 0 0 6.9 6.3 4.4 4.4 0 0 0 7 15z" />
    <path d="M9 18l-.6 1.6M13 18l-.6 1.6M17 18l-.6 1.6" />
  </S>
);
/** 放大镜小脸 */
export const ISearchFace = (p: P) => (
  <S {...p}>
    <circle cx="10.5" cy="10.5" r="6.5" />
    <path d="M15.5 15.5l4.5 4.5" />
    <circle cx="8.4" cy="10" r=".8" fill="currentColor" />
    <circle cx="12.6" cy="10" r=".8" fill="currentColor" />
    <path d="M9.6 12.4c.5.4 1.3.4 1.8 0" />
  </S>
);
/** 小熊脸 + 闪光 */
export const IBearFace = (p: P) => (
  <S {...p}>
    <circle cx="11" cy="13" r="7" />
    <circle cx="5.8" cy="7.6" r="1.8" />
    <circle cx="16.2" cy="7.6" r="1.8" />
    <circle cx="8.6" cy="12.6" r=".8" fill="currentColor" />
    <circle cx="13.4" cy="12.6" r=".8" fill="currentColor" />
    <ellipse cx="11" cy="15.4" rx="1.6" ry="1.1" />
    <path d="M20 3.5v3M18.5 5h3" />
  </S>
);
export const IHeart = (p: P) => <S {...p}><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" /></S>;
export const IHome = (p: P) => <S {...p}><path d="M4 11l8-6.5 8 6.5V20H4z" /><path d="M10 20v-5h4v5" /></S>;
export const IChat = (p: P) => <S {...p}><path d="M5 18.5V6.5A2.5 2.5 0 0 1 7.5 4h9A2.5 2.5 0 0 1 19 6.5v7a2.5 2.5 0 0 1-2.5 2.5H9z" /><path d="M9 9.5h6M9 12.5h4" /></S>;
export const IUsers = (p: P) => <S {...p}><circle cx="9" cy="8.5" r="3.5" /><path d="M3 19.5a6 6 0 0 1 12 0" /><path d="M16 5.5a3.2 3.2 0 0 1 0 6.2M18 14.5a5.5 5.5 0 0 1 3 5" /></S>;
export const IMoon = (p: P) => <S {...p}><path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z" /></S>;
export const IFeather = (p: P) => <S {...p}><path d="M20 4c-8 0-13 5-13 13v3" /><path d="M7 17c6 0 11-4 13-13" /><path d="M10 13h6" /></S>;
export const IUser = (p: P) => <S {...p}><circle cx="12" cy="8.5" r="4" /><path d="M4.5 20a7.5 7.5 0 0 1 15 0" /></S>;
export const IPlay = (p: P) => <svg viewBox="0 0 24 24" {...p}><path d="M8 5.5v13l10.5-6.5z" fill="currentColor" /></svg>;
export const IPause = (p: P) => <svg viewBox="0 0 24 24" {...p}><rect x="7" y="5.5" width="3.4" height="13" rx="1.2" fill="currentColor" /><rect x="13.6" y="5.5" width="3.4" height="13" rx="1.2" fill="currentColor" /></svg>;
export const IPrev = (p: P) => <svg viewBox="0 0 24 24" {...p}><path d="M17.5 6v12L9 12z" fill="currentColor" /><rect x="6" y="6" width="2" height="12" rx="1" fill="currentColor" /></svg>;
export const INext = (p: P) => <svg viewBox="0 0 24 24" {...p}><path d="M6.5 6v12L15 12z" fill="currentColor" /><rect x="16" y="6" width="2" height="12" rx="1" fill="currentColor" /></svg>;
export const IMusic = (p: P) => <S {...p}><path d="M9 17.5V6l10-2v11.5" /><circle cx="6.5" cy="17.5" r="2.5" /><circle cx="16.5" cy="15.5" r="2.5" /></S>;
export const IHeadphone = (p: P) => <S {...p}><path d="M4 15v-3a8 8 0 0 1 16 0v3" /><rect x="3.5" y="14" width="4" height="6" rx="1.6" /><rect x="16.5" y="14" width="4" height="6" rx="1.6" /></S>;
export const IList = (p: P) => <S {...p}><path d="M8 7h12M8 12h12M8 17h12M4 7h.01M4 12h.01M4 17h.01" /></S>;
export const ILoop = (p: P) => <S {...p}><path d="M17 4l3 3-3 3" /><path d="M4 12V10a3 3 0 0 1 3-3h13" /><path d="M7 20l-3-3 3-3" /><path d="M20 12v2a3 3 0 0 1-3 3H4" /></S>;
export const IShuffle = (p: P) => <S {...p}><path d="M16 4h4v4M4 20L20 4M16 20h4v-4M4 4l6 6M14 14l6 6" /></S>;
export const IImage = (p: P) => <S {...p}><rect x="3.5" y="4.5" width="17" height="15" rx="3" /><circle cx="9" cy="10" r="1.6" /><path d="M20 16l-5-5-8 8.5" /></S>;
export const ISmile = (p: P) => <S {...p}><circle cx="12" cy="12" r="8.5" /><path d="M8.5 14a4 4 0 0 0 7 0" /><path d="M9 9.5h.01M15 9.5h.01" strokeWidth={2.2} /></S>;
export const IPhone = (p: P) => <S {...p}><path d="M5 4.5h3l1.5 4-2 1.3a10 10 0 0 0 6.7 6.7l1.3-2 4 1.5v3a1.5 1.5 0 0 1-1.6 1.5A15.5 15.5 0 0 1 3.5 6.1 1.5 1.5 0 0 1 5 4.5z" /></S>;
export const ITrash = (p: P) => <S {...p}><path d="M4.5 7h15M9.5 7V4.8h5V7M6.5 7l1 12.5h9l1-12.5" /></S>;
export const IEdit = (p: P) => <S {...p}><path d="M4 20h4L19 9l-4-4L4 16z" /></S>;
export const IChevron = (p: P) => <S {...p}><path d="M9 6l6 6-6 6" /></S>;
export const ISpark = (p: P) => <svg viewBox="0 0 24 24" {...p}><path d="M12 2c.6 4.6 2.4 7.4 7 8-4.6.6-6.4 3.4-7 8-.6-4.6-2.4-7.4-7-8 4.6-.6 6.4-3.4 7-8z" fill="currentColor" /></svg>;
export const IHand = (p: P) => <S {...p}><path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11M11 10.5V4a1.5 1.5 0 0 1 3 0v7M14 10.5V5.5a1.5 1.5 0 0 1 3 0V14a6 6 0 0 1-6 6h-.5a6 6 0 0 1-5-2.7L3.6 14a1.5 1.5 0 0 1 2.4-1.8L8 14.5" /></S>;
export const IGallery = (p: P) => <S {...p}><circle cx="12" cy="12" r="3" /><circle cx="12" cy="12" r="8.5" strokeDasharray="2 3" /></S>;
export const IBell = (p: P) => <S {...p}><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></S>;
export const ICheck = (p: P) => <S {...p}><path d="M5 12.5l4.5 4.5L19 7.5" /></S>;
export const IMinimize = (p: P) => <S {...p}><rect x="4" y="5" width="16" height="14" rx="3" /><rect x="11" y="11" width="6" height="5" rx="1" fill="currentColor" /></S>;
export const IMic = (p: P) => <S {...p}><rect x="9" y="3.5" width="6" height="11" rx="3" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5" /></S>;
