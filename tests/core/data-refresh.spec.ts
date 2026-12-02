import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { DataRefresh } from '@core/data-refresh';
import { Sync } from '@core/sync';

/** Sync replaced by a pending count and a `reload` the test answers. */
function setup(pending = 0) {
  const pendingCount = signal(pending);
  const reload = vi.fn<() => Promise<boolean>>().mockResolvedValue(true);
  TestBed.configureTestingModule({
    providers: [DataRefresh, { provide: Sync, useValue: { pendingCount, reload } }],
  });
  return { refresh: TestBed.inject(DataRefresh), pendingCount, reload };
}

function goOffline(): void {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  window.dispatchEvent(new Event('offline'));
}

describe('DataRefresh', () => {
  it('reloads the whole copy and ends as done', async () => {
    const { refresh, reload } = setup();
    expect(await refresh.refresh()).toBe('done');
    expect(reload).toHaveBeenCalledOnce();
    expect(refresh.outcome()).toBe('done');
    expect(refresh.working()).toBe(false);
  });

  it('says it is sending while changes wait, then downloading', async () => {
    const { refresh, pendingCount, reload } = setup(2);
    let land: (landed: boolean) => void = () => undefined;
    reload.mockImplementation(() => new Promise(resolve => (land = resolve)));

    const running = refresh.refresh();
    expect(refresh.working()).toBe(true);
    expect(refresh.step()).toBe('sending');
    pendingCount.set(0);
    expect(refresh.step()).toBe('downloading');
    land(true);
    await running;
    expect(refresh.step()).toBeNull();
  });

  it('stops with the count when changes are still waiting: nothing was dropped', async () => {
    const { refresh, reload } = setup(3);
    reload.mockResolvedValue(false);
    expect(await refresh.refresh()).toBe('pending');
    expect(refresh.leftPending()).toBe(3);
  });

  it('never calls the sync while offline', async () => {
    goOffline();
    const { refresh, reload } = setup();
    expect(refresh.online()).toBe(false);
    expect(await refresh.refresh()).toBe('offline');
    expect(reload).not.toHaveBeenCalled();
  });

  it('tells a lost connection from a server failure', async () => {
    const { refresh, reload } = setup();
    reload.mockResolvedValueOnce(false);
    expect(await refresh.refresh()).toBe('failed');

    reload.mockImplementationOnce(() => {
      goOffline();
      return Promise.resolve(false);
    });
    expect(await refresh.refresh()).toBe('offline');
  });

  it('runs one refresh at a time and clears the last outcome on demand', async () => {
    const { refresh, reload } = setup();
    const first = refresh.refresh();
    expect(await refresh.refresh()).toBeNull();
    await first;
    expect(reload).toHaveBeenCalledOnce();

    refresh.clear();
    expect(refresh.outcome()).toBeNull();
  });
});
