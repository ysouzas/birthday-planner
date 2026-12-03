import { Injector, runInInjectionContext, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { debounced, LIVE_REGION_DEBOUNCE_MS } from '@core/debounced';

describe('debounced', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function setup(initial: string) {
    const source = signal(initial);
    const settled = runInInjectionContext(TestBed.inject(Injector), () => debounced(source));
    TestBed.tick();
    return { source, settled };
  }

  it('starts with the current value', () => {
    const { settled } = setup('46 adults');
    expect(settled()).toBe('46 adults');
  });

  it('takes a new value only after it has stayed the same for the delay', () => {
    const { source, settled } = setup('46 adults');
    source.set('4 adults');
    TestBed.tick();
    vi.advanceTimersByTime(LIVE_REGION_DEBOUNCE_MS - 1);
    source.set('40 adults');
    TestBed.tick();
    vi.advanceTimersByTime(LIVE_REGION_DEBOUNCE_MS - 1);
    expect(settled()).toBe('46 adults');

    vi.advanceTimersByTime(1);
    expect(settled()).toBe('40 adults');
  });
});
