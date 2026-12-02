import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';

import { INSTALL_HINT_KEY, InstallHint, shouldSuggestInstall } from '@core/install-hint';

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36';

const nav = (userAgent: string, platform = 'iPhone', maxTouchPoints = 5) =>
  ({ userAgent, platform, maxTouchPoints }) as Navigator;

describe('shouldSuggestInstall', () => {
  it('suggests it on an iPhone in Safari', () => {
    expect(shouldSuggestInstall(nav(IPHONE), false)).toBe(true);
  });

  it('does not suggest it once opened from the Home Screen', () => {
    expect(shouldSuggestInstall(nav(IPHONE), true)).toBe(false);
  });

  it('detects an iPad that reports itself as a Mac, but not a real Mac', () => {
    expect(shouldSuggestInstall(nav('Mozilla/5.0 (Macintosh)', 'MacIntel', 5), false)).toBe(true);
    expect(shouldSuggestInstall(nav('Mozilla/5.0 (Macintosh)', 'MacIntel', 0), false)).toBe(false);
  });

  it('does not suggest it on Android or desktop', () => {
    expect(shouldSuggestInstall(nav(ANDROID, 'Linux armv8l'), false)).toBe(false);
    expect(shouldSuggestInstall(nav('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Win32', 0), false)).toBe(false);
  });

  it('reads the real navigator and display mode by default', () => {
    expect(shouldSuggestInstall()).toBe(false); // jsdom is not an iPhone
  });
});

describe('InstallHint', () => {
  const asIphone = () => vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(IPHONE);

  it('shows the tip on an iPhone in Safari until it is dismissed, and remembers that', () => {
    asIphone();
    const hint = TestBed.inject(InstallHint);
    expect(hint.visible()).toBe(true);

    hint.dismiss();
    expect(hint.visible()).toBe(false);
    expect(localStorage.getItem(INSTALL_HINT_KEY)).toBe('1');
  });

  it('stays hidden after an earlier dismiss', () => {
    asIphone();
    localStorage.setItem(INSTALL_HINT_KEY, '1');
    expect(TestBed.inject(InstallHint).visible()).toBe(false);
  });

  it('stays hidden once installed (standalone display mode)', () => {
    asIphone();
    vi.spyOn(window, 'matchMedia').mockImplementation(
      query => ({ matches: query === '(display-mode: standalone)' }) as MediaQueryList
    );
    expect(TestBed.inject(InstallHint).visible()).toBe(false);
  });

  it('never shows on other devices', () => {
    expect(TestBed.inject(InstallHint).visible()).toBe(false);
  });

  it('still works when storage is blocked', () => {
    asIphone();
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    const hint = TestBed.inject(InstallHint);
    expect(hint.visible()).toBe(true);
    expect(() => hint.dismiss()).not.toThrow();
    expect(hint.visible()).toBe(false);
  });
});
