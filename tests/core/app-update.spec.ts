import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';

import { AppUpdate, RELOAD, UPDATE_SCREEN_MIN_MS } from '@core/app-update';

import { fakeSwUpdate, versionReady } from '../helpers/sw-update';

/** Empty routed screen used as a navigation target. */
@Component({ template: '' })
class Blank {}

describe('AppUpdate', () => {
  let reload: ReturnType<typeof vi.fn>;
  let visibility: DocumentVisibilityState;

  function setup(enabled = true) {
    const fake = fakeSwUpdate(enabled);
    reload = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        ...fake.providers,
        { provide: RELOAD, useValue: reload },
        provideRouter(['', 'guests', 'more', 'more/import', 'access'].map(path => ({ path, component: Blank }))),
      ],
    });
    return { sw: fake.sw, update: TestBed.inject(AppUpdate), router: TestBed.inject(Router) };
  }

  function setVisibility(state: DocumentVisibilityState): void {
    visibility = state;
    document.dispatchEvent(new Event('visibilitychange'));
  }

  /** Lets the pending promises settle and the update screen's minimum time pass. */
  async function finish(): Promise<void> {
    await vi.advanceTimersByTimeAsync(UPDATE_SCREEN_MIN_MS);
  }

  beforeEach(() => {
    vi.useFakeTimers();
    visibility = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('does nothing without a service worker (dev builds, tests)', async () => {
    const { sw, update } = setup(false);
    update.start();
    expect(update.enabled).toBe(false);
    expect(sw.checkForUpdate).not.toHaveBeenCalled();
    await expect(update.check()).resolves.toBe('off');
  });

  it('checks for a new version when the app opens', async () => {
    const { sw, update } = setup();
    update.start();
    expect(sw.checkForUpdate).toHaveBeenCalledTimes(1);
    await finish();
    expect(update.updating()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it('checks again every time the app comes back to the foreground, never in the background', async () => {
    const { sw, update } = setup();
    update.start();
    await finish();
    setVisibility('hidden');
    expect(sw.checkForUpdate).toHaveBeenCalledTimes(1);
    setVisibility('visible');
    expect(sw.checkForUpdate).toHaveBeenCalledTimes(2);
  });

  it('shows the update screen for a found version, activates it and reloads after the minimum time', async () => {
    const { sw, update } = setup();
    sw.checkForUpdate.mockResolvedValue(true);
    update.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(update.updating()).toBe(true);
    expect(sw.activateUpdate).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
    await finish();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('applies a VERSION_READY event once, even if the check also found it', async () => {
    const { sw, update } = setup();
    sw.checkForUpdate.mockResolvedValue(true);
    update.start();
    sw.versionUpdates.next(versionReady());
    await finish();
    expect(sw.activateUpdate).toHaveBeenCalledTimes(1);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('ignores version events other than VERSION_READY', async () => {
    const { sw, update } = setup();
    update.start();
    sw.versionUpdates.next({ type: 'VERSION_DETECTED', version: { hash: 'new' } });
    await finish();
    expect(update.updating()).toBe(false);
  });

  it('still reloads when activating the new version fails', async () => {
    const { sw, update } = setup();
    sw.activateUpdate.mockRejectedValue(new Error('gone'));
    update.start();
    sw.versionUpdates.next(versionReady());
    await finish();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('reloads right away when the cached version is unrecoverable', () => {
    const { sw, update } = setup();
    update.start();
    sw.unrecoverable.next({ type: 'UNRECOVERABLE_STATE', reason: 'evicted' });
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it.each(['/more/import', '/access'])('holds a new version on %s until the user leaves', async url => {
    const { sw, update, router } = setup();
    await router.navigateByUrl(url);
    update.start();
    sw.versionUpdates.next(versionReady());
    await finish();
    expect(update.updating()).toBe(false);

    await router.navigateByUrl('/guests');
    expect(update.updating()).toBe(true);
    await finish();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does not hold a new version on the More screen', async () => {
    const { sw, update, router } = setup();
    await router.navigateByUrl('/more');
    update.start();
    sw.versionUpdates.next(versionReady());
    await vi.advanceTimersByTimeAsync(0);
    expect(update.updating()).toBe(true);
  });

  it('applies a held version when the app goes to the background', async () => {
    const { sw, update, router } = setup();
    await router.navigateByUrl('/more/import');
    update.start();
    sw.versionUpdates.next(versionReady());
    setVisibility('hidden');
    expect(update.updating()).toBe(true);
    await finish();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('reports what a manual check found', async () => {
    const { sw, update } = setup();
    await expect(update.check()).resolves.toBe('latest');
    sw.checkForUpdate.mockRejectedValue(new Error('offline'));
    await expect(update.check()).resolves.toBe('failed');
    sw.checkForUpdate.mockResolvedValue(true);
    await expect(update.check()).resolves.toBe('found');
    expect(update.updating()).toBe(true);
  });

  it('answers a manual check made during the opening check with that check’s result', async () => {
    const { sw, update } = setup();
    let answer!: (found: boolean) => void;
    sw.checkForUpdate.mockReturnValue(new Promise<boolean>(done => (answer = done)));
    update.start();
    const manual = update.check();
    answer(true);
    await expect(manual).resolves.toBe('found');
    expect(sw.checkForUpdate).toHaveBeenCalledTimes(1);
    expect(update.updating()).toBe(true);
  });

  it('starts only once', () => {
    const { sw, update } = setup();
    update.start();
    update.start();
    expect(sw.checkForUpdate).toHaveBeenCalledTimes(1);
  });
});
