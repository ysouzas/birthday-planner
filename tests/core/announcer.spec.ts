import { TestBed } from '@angular/core/testing';

import { ANNOUNCE_DELAY_MS, Announcer } from '@core/announcer';

describe('Announcer', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('sets the message only after the delay, so the focused field is read first', () => {
    const announcer = TestBed.inject(Announcer);
    announcer.announce('Missing or invalid value: Name');
    expect(announcer.message()).toBe('');

    vi.advanceTimersByTime(ANNOUNCE_DELAY_MS - 1);
    expect(announcer.message()).toBe('');
    vi.advanceTimersByTime(1);
    expect(announcer.message()).toBe('Missing or invalid value: Name');
  });

  it('clears first, so the same text twice is read twice', () => {
    const announcer = TestBed.inject(Announcer);
    announcer.announce('Enter your name', 0);
    vi.advanceTimersByTime(0);
    expect(announcer.message()).toBe('Enter your name');

    announcer.announce('Enter your name', 0);
    expect(announcer.message()).toBe('');
    vi.advanceTimersByTime(0);
    expect(announcer.message()).toBe('Enter your name');
  });

  it('keeps only the last of two quick messages', () => {
    const announcer = TestBed.inject(Announcer);
    announcer.announce('First');
    announcer.announce('Second');
    vi.advanceTimersByTime(ANNOUNCE_DELAY_MS);
    expect(announcer.message()).toBe('Second');
  });

  it('clear drops the message and the one still waiting', () => {
    const announcer = TestBed.inject(Announcer);
    announcer.announce('Shown', 0);
    vi.advanceTimersByTime(0);
    announcer.announce('Waiting');
    announcer.clear();
    vi.advanceTimersByTime(ANNOUNCE_DELAY_MS);
    expect(announcer.message()).toBe('');
  });
});
