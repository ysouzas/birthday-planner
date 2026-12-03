import { TestBed } from '@angular/core/testing';

import { DESKTOP_QUERY, Viewport } from '@core/viewport';

type Listener = (event: MediaQueryListEvent) => void;

/** A matchMedia whose answer the test changes, firing `change` like a resize would. */
function fakeMedia(initial: boolean) {
  const listeners = new Set<Listener>();
  const queries: string[] = [];
  const list = {
    matches: initial,
    addEventListener: (_type: string, listener: Listener, options?: AddEventListenerOptions) => {
      listeners.add(listener);
      options?.signal?.addEventListener('abort', () => listeners.delete(listener));
    },
    removeEventListener: (_type: string, listener: Listener) => listeners.delete(listener),
  };
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => {
      queries.push(query);
      return list;
    },
  });
  const resize = (matches: boolean) => listeners.forEach(listener => listener({ matches } as MediaQueryListEvent));
  return { queries, listeners, resize };
}

describe('Viewport', () => {
  it('starts from the current size of the window', () => {
    const media = fakeMedia(true);
    expect(TestBed.inject(Viewport).desktop()).toBe(true);
    expect(media.queries).toEqual([DESKTOP_QUERY]);
  });

  it('follows resizes and stops listening when destroyed', () => {
    const media = fakeMedia(false);
    const viewport = TestBed.inject(Viewport);
    expect(viewport.desktop()).toBe(false);
    media.resize(true);
    expect(viewport.desktop()).toBe(true);
    TestBed.resetTestingModule();
    expect(media.listeners.size).toBe(0);
  });
});
