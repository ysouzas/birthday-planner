// Global test setup: runs before every spec file (angular.json `test.options.setupFiles`).
import { afterEach, beforeEach, vi } from 'vitest';

/** jsdom has no matchMedia. Nothing matches unless a spec overrides it. */
function fakeMatchMedia(query: string): MediaQueryList {
  return {
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  };
}

beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: fakeMatchMedia });
});

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});
