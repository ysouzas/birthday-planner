/** Enough of `navigator` to tell the device apart; a parameter so specs can pass any device. */
export interface BrowserInfo {
  userAgent: string;
  maxTouchPoints: number;
}

const current = (): BrowserInfo => ({ userAgent: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints });

/** iPadOS 13+ Safari reports a Mac user agent: a "Mac" with a touch screen is an iPad. */
const isIpad = ({ userAgent, maxTouchPoints }: BrowserInfo): boolean =>
  /iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);

/** iPhone, iPod or iPad (any browser: on iOS they all run WebKit and add to the Home Screen from Share). */
export const isIos = (device: BrowserInfo = current()): boolean =>
  /iPhone|iPod/.test(device.userAgent) || isIpad(device);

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

/** Running from the Home Screen (installed PWA) rather than in a browser tab. */
export function isStandalone(): boolean {
  const legacy = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return legacy || window.matchMedia('(display-mode: standalone)').matches;
}

/**
 * The access screen asks iPhone users to install first: an installed iOS PWA has its own storage, separate from
 * Safari, so a device approved in Safari would not be signed in from the Home Screen icon.
 */
export const shouldSuggestInstall = (device: BrowserInfo = current()): boolean => isIos(device) && !isStandalone();
