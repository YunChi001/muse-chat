import { Device } from '@capacitor/device';

export interface Sense {
  text: string;
  short: string;
  /** 是否值得在思考块里显示（如电量低） */
  notable: boolean;
}

/** 感知：手机电量、是否充电、网络。让角色像参考里那样提醒“把手机插上电，35%了” */
export async function getSense(): Promise<Sense | null> {
  try {
    const b = await Device.getBatteryInfo();
    const parts: string[] = [];
    let short = '';
    let notable = false;
    if (typeof b.batteryLevel === 'number' && b.batteryLevel >= 0) {
      const pct = Math.round(b.batteryLevel * 100);
      parts.push(`对方手机电量 ${pct}%${b.isCharging ? '（正在充电）' : '（没在充电）'}`);
      short = `电量 ${pct}%`;
      notable = pct <= 30 && !b.isCharging;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) parts.push('对方现在网络不太好');
    if (!parts.length) return null;
    return { text: parts.join('；') + '。只有在合适的时候才自然地提一句（比如电量低时提醒充电），不要每次都说。', short, notable };
  } catch {
    return null;
  }
}
