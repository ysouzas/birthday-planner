import { TestBed } from '@angular/core/testing';

import { Connectivity } from '@core/connectivity';

describe('Connectivity', () => {
  let visibility: DocumentVisibilityState;

  function setVisibility(state: DocumentVisibilityState): void {
    visibility = state;
    document.dispatchEvent(new Event('visibilitychange'));
  }

  beforeEach(() => {
    visibility = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  });

  it('follows the online and offline events', () => {
    const connectivity = TestBed.inject(Connectivity);
    window.dispatchEvent(new Event('offline'));
    expect(connectivity.online()).toBe(false);
    window.dispatchEvent(new Event('online'));
    expect(connectivity.online()).toBe(true);
  });

  it('reports every moment worth syncing: online, visible again and focus', () => {
    const connectivity = TestBed.inject(Connectivity);
    const resumed = vi.fn();
    const unsubscribe = connectivity.onResume(resumed);

    window.dispatchEvent(new Event('online'));
    setVisibility('hidden');
    setVisibility('visible');
    window.dispatchEvent(new Event('focus'));
    unsubscribe();
    window.dispatchEvent(new Event('focus'));

    expect(resumed.mock.calls).toEqual([['online'], ['visible'], ['focus']]);
  });

  it('tracks visibility and reports going to the background', () => {
    const connectivity = TestBed.inject(Connectivity);
    const hidden = vi.fn();
    connectivity.onHide(hidden);
    setVisibility('hidden');
    expect(connectivity.visible()).toBe(false);
    expect(hidden).toHaveBeenCalledTimes(1);
    setVisibility('visible');
    expect(connectivity.visible()).toBe(true);
  });
});
