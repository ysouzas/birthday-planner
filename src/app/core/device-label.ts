/** Enough of `navigator` to tell the device apart; a parameter so specs can pass any device. */
export interface BrowserInfo {
  userAgent: string;
  maxTouchPoints: number;
}

const current = (): BrowserInfo => ({ userAgent: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints });

/** iPadOS 13+ Safari reports a Mac user agent: a "Mac" with a touch screen is an iPad. */
const isIpad = ({ userAgent, maxTouchPoints }: BrowserInfo): boolean =>
  /iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);

/**
 * A default name for this device, from the user agent, for the "Device name" field: the person can change it.
 * Generic on purpose: never the model or the owner.
 */
export function deviceLabel(device: BrowserInfo = current()): string {
  const ua = device.userAgent;
  if (/iPhone|iPod/.test(ua)) {
    return 'iPhone';
  }
  if (isIpad(device)) {
    return 'iPad';
  }
  if (/Android/.test(ua)) {
    return 'Android';
  }
  if (/Macintosh|Mac OS X/.test(ua)) {
    return 'Mac';
  }
  if (/Windows/.test(ua)) {
    return 'Windows';
  }
  return 'Browser';
}
