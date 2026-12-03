import { Service, signal } from '@angular/core';

/** localStorage key that remembers the tip was dismissed on this device. */
export const INSTALL_HINT_KEY = 'birthday-planner.install-hint-dismissed';

/** iPhone/iPad in Safari, not opened from the Home Screen. */
export function shouldSuggestInstall(nav: Navigator = navigator, standalone = isStandalone()): boolean {
  const ios = /iphone|ipad|ipod/i.test(nav.userAgent) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
  return ios && !standalone;
}

function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    // iOS Safari's own flag for a Home Screen launch; not in TypeScript's DOM lib, so feature-detected.
    ('standalone' in navigator && navigator.standalone === true)
  );
}

/** Storage can be blocked (private mode, disabled site data): the tip then simply shows again next time. */
function wasDismissed(): boolean {
  try {
    return localStorage.getItem(INSTALL_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * "Add to Home Screen" tip for iOS Safari, which has no install prompt: installed, the app opens full screen, works
 * offline and iOS keeps its storage. `visible` is true until the user dismisses it on this device.
 */
@Service()
export class InstallHint {
  private readonly show = signal(shouldSuggestInstall() && !wasDismissed());
  readonly visible = this.show.asReadonly();

  dismiss(): void {
    this.show.set(false);
    try {
      localStorage.setItem(INSTALL_HINT_KEY, '1');
    } catch {}
  }
}
