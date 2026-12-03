import { TestBed } from '@angular/core/testing';

import { ANNOUNCE_DELAY_MS, Announcer } from '@core/announcer';
import { TOAST_MS, Toasts } from '@core/toasts';

import { useDeviceLanguage } from '../helpers/language';

describe('Toasts', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    useDeviceLanguage('en-US');
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const messages = (toasts: Toasts): string[] => toasts.toasts().map(toast => toast.message);

  it('shows a toast for TOAST_MS and reads it out with its action', () => {
    const toasts = TestBed.inject(Toasts);
    const announcer = TestBed.inject(Announcer);
    toasts.show('Guest A moved to the trash', { label: 'Undo', run: () => undefined });
    expect(messages(toasts)).toEqual(['Guest A moved to the trash']);

    vi.advanceTimersByTime(ANNOUNCE_DELAY_MS);
    expect(announcer.message()).toBe('Guest A moved to the trash. Undo available.');

    vi.advanceTimersByTime(TOAST_MS - ANNOUNCE_DELAY_MS - 1);
    expect(messages(toasts)).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(messages(toasts)).toEqual([]);
  });

  it('reads a toast without an action as it is, in Portuguese too', () => {
    useDeviceLanguage('pt-BR');
    const toasts = TestBed.inject(Toasts);
    toasts.show('Pronto');
    vi.advanceTimersByTime(ANNOUNCE_DELAY_MS);
    expect(TestBed.inject(Announcer).message()).toBe('Pronto');
  });

  it('never goes while focus or pointer is on it, and gets its whole time again once let go', () => {
    const toasts = TestBed.inject(Toasts);
    const id = toasts.show('Guest A moved to the trash');
    vi.advanceTimersByTime(TOAST_MS - 1);
    toasts.hold(id, 'focus', true);
    toasts.hold(id, 'pointer', true);
    vi.advanceTimersByTime(TOAST_MS * 3);
    toasts.hold(id, 'focus', false);
    vi.advanceTimersByTime(TOAST_MS * 3);
    expect(messages(toasts)).toHaveLength(1);

    toasts.hold(id, 'pointer', false);
    vi.advanceTimersByTime(TOAST_MS - 1);
    expect(messages(toasts)).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(messages(toasts)).toEqual([]);
  });

  it('runs the action once, stays while it runs, then goes', async () => {
    const toasts = TestBed.inject(Toasts);
    let finish: () => void = () => undefined;
    const run = vi.fn(() => new Promise<void>(resolve => (finish = resolve)));
    const id = toasts.show('Task A moved to the trash', { label: 'Undo', run });

    const acting = toasts.act(id);
    void toasts.act(id);
    expect(run).toHaveBeenCalledTimes(1);
    expect(toasts.toasts()[0]?.busy).toBe(true);
    vi.advanceTimersByTime(TOAST_MS * 2);
    expect(messages(toasts)).toHaveLength(1);

    finish();
    await acting;
    expect(messages(toasts)).toEqual([]);
  });

  it('dismisses one toast and keeps the others', () => {
    const toasts = TestBed.inject(Toasts);
    const first = toasts.show('Guest A moved to the trash');
    toasts.show('Guest B moved to the trash');
    toasts.dismiss(first);
    expect(messages(toasts)).toEqual(['Guest B moved to the trash']);
  });
});
