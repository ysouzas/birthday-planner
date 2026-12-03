import { TestBed } from '@angular/core/testing';

import { openDB } from 'idb';

import { GuestsState } from '@core/guests-state';
import { Identity } from '@core/identity';
import { DB_NAME, LocalDb } from '@core/local-db';
import { MutationQueue } from '@core/mutation-queue';
import { Store } from '@core/store';
import { POLL_MS, RETRY_BASE_MS, RETRY_MAX_MS, retryDelay, SEND_DEBOUNCE_MS, Sync } from '@core/sync';
import { MAX_MUTATION_OPS } from '@shared/sync';

import { GRANTED } from '../helpers/http';
import {
  fakeSyncApi,
  guest,
  httpError,
  settle,
  syncAnswer,
  T0,
  T1,
  T2,
  useFakeIndexedDb,
  until,
  useSyncFakeTimers,
} from '../helpers/sync';

import type { MutationOp } from '@shared/sync';

let visibility: DocumentVisibilityState;

function setVisibility(state: DocumentVisibilityState): void {
  visibility = state;
  document.dispatchEvent(new Event('visibilitychange'));
}

function setup(deviceId = GRANTED.deviceId) {
  const fake = fakeSyncApi();
  TestBed.configureTestingModule({ providers: fake.providers });
  TestBed.inject(Identity).signIn({ ...GRANTED, deviceId });
  return {
    api: fake.api,
    sync: TestBed.inject(Sync),
    store: TestBed.inject(Store),
    queue: TestBed.inject(MutationQueue),
    guests: TestBed.inject(GuestsState),
  };
}

/** Moves the fake clock and lets IndexedDB and the promise chains catch up. */
async function advance(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  await settle();
}

const sentOps = (calls: [readonly MutationOp[]][]) => calls.map(([ops]) => ops);
const ids = (list: readonly { id: string }[]) => list.map(item => item.id);

describe('retryDelay', () => {
  it('starts at 2 s, doubles and stops at 60 s, minus up to 20 % jitter', () => {
    const none = () => 0;
    expect([1, 2, 3, 5, 6, 12].map(n => retryDelay(n, none))).toEqual([2000, 4000, 8000, 32000, 60000, 60000]);
    expect(retryDelay(1, () => 1)).toBe(RETRY_BASE_MS * 0.8);
    expect(retryDelay(20, () => 0.5)).toBeLessThanOrEqual(RETRY_MAX_MS);
  });
});

describe('Sync', () => {
  useFakeIndexedDb();

  beforeEach(() => {
    useSyncFakeTimers();
    visibility = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    vi.spyOn(Math, 'random').mockReturnValue(0);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('pulls a full copy first, then only what changed since the cursor, every 30 s while visible', async () => {
    const { api, sync, store } = setup();
    api.pull
      .mockResolvedValueOnce(syncAnswer({ full: true, cursor: T1, docs: { guest: [guest('g1'), guest('g2')] } }))
      .mockResolvedValueOnce(
        syncAnswer({
          cursor: T2,
          docs: { guest: [guest('g2', { updatedAt: T2, deletedAt: T2 }), guest('g3', { updatedAt: T2 })] },
        })
      );

    await sync.start();
    expect(api.pull).toHaveBeenLastCalledWith(null);
    expect(ids(store.docs('guest')())).toEqual(['g1', 'g2']);
    expect(sync.status()).toBe('synced');
    expect(sync.lastSyncedAt()).not.toBeNull();

    await advance(POLL_MS - 1);
    expect(api.pull).toHaveBeenCalledTimes(1);
    await advance(1);
    // The timer's poll goes at low priority; the first load kept the default.
    expect(api.pull).toHaveBeenLastCalledWith(T1, 'low');
    expect(ids(store.docs('guest')())).toEqual(['g1', 'g3']); // the tombstone is gone from the list
  });

  it('shows a change at once, sends it shortly after, before pulling', async () => {
    const { api, sync, guests } = setup();
    api.pull.mockResolvedValueOnce(syncAnswer({ full: true, docs: { guest: [guest('g1')] } }));
    await sync.start();

    await guests.patch('g1', { rsvp: 'confirmed' });
    expect(guests.get('g1')?.rsvp).toBe('confirmed');
    expect(sync.pendingCount()).toBe(1);
    expect(api.push).not.toHaveBeenCalled();

    await advance(SEND_DEBOUNCE_MS);
    expect(sentOps(api.push.mock.calls)).toEqual([
      [
        expect.objectContaining({
          target: 'guest',
          docId: 'g1',
          action: 'patch',
          fields: { rsvp: 'confirmed' },
          baseUpdatedAt: T0,
        }),
      ],
    ]);
    expect(api.push.mock.invocationCallOrder[0]).toBeLessThan(api.pull.mock.invocationCallOrder[1]);
    expect(sync.pendingCount()).toBe(0);
    expect(guests.get('g1')).toMatchObject({ rsvp: 'confirmed', updatedAt: T2 });
  });

  it('sends the queue in chunks of 200, in order', async () => {
    const { api, sync, store } = setup();
    await sync.start();
    const docIds = Array.from({ length: MAX_MUTATION_OPS + 1 }, (_, i) => `g${i}`);
    for (const docId of docIds) {
      await store.mutate('guest', docId, 'patch', { rsvp: 'confirmed' });
    }

    await advance(SEND_DEBOUNCE_MS);
    await until(() => sync.pendingCount() === 0); // hundreds of IndexedDB writes take many rounds
    const chunks = sentOps(api.push.mock.calls);
    expect(chunks.map(chunk => chunk.length)).toEqual([MAX_MUTATION_OPS, 1]);
    expect(chunks.flat().map(op => op.docId)).toEqual(docIds);
    expect(sync.pendingCount()).toBe(0);
  });

  it('keeps applied, conflicting and refused answers apart', async () => {
    const { api, sync, guests } = setup();
    api.pull.mockResolvedValueOnce(
      syncAnswer({ full: true, docs: { guest: [guest('g1'), guest('g2'), guest('g3')] } })
    );
    await sync.start();
    await guests.patch('g1', { rsvp: 'confirmed' });
    await guests.patch('g2', { dietary: 'Vegetarian' });
    await guests.patch('g3', { phone: '000' });
    api.push.mockImplementationOnce(([a, b, c]) =>
      Promise.resolve({
        now: T2,
        results: [
          { opId: a.opId, status: 'applied', doc: guest('g1', { rsvp: 'confirmed', updatedAt: T2 }) },
          {
            opId: b.opId,
            status: 'conflict',
            doc: guest('g2', { dietary: 'Gluten free', updatedAt: T1 }),
            conflicts: [
              { field: 'dietary', mine: 'Vegetarian', server: 'Gluten free', serverBy: 'Guest B', serverAt: T1 },
            ],
          },
          { opId: c.opId, status: 'refused', error: { code: 'field-invalid', params: { field: 'phone' } } },
        ],
      })
    );

    await advance(SEND_DEBOUNCE_MS);
    expect(sync.pendingCount()).toBe(0);
    expect(guests.get('g1')?.rsvp).toBe('confirmed');
    expect(sync.conflicts()).toHaveLength(1);
    expect(guests.get('g2')?.dietary).toBe('Gluten free');
    expect(sync.refused()).toMatchObject([{ docId: 'g3', issue: { code: 'field-invalid' } }]);
    expect(guests.get('g3')?.phone).toBeUndefined(); // the server's version is back

    await sync.resolveConflict(sync.conflicts()[0].opId, 'dietary', 'mine');
    await advance(SEND_DEBOUNCE_MS);
    expect(sentOps(api.push.mock.calls).at(-1)).toEqual([
      expect.objectContaining({ docId: 'g2', fields: { dietary: 'Vegetarian' }, baseUpdatedAt: T1 }),
    ]);
    expect(sync.conflicts()).toEqual([]);
  });

  it.each([
    [0, 'offline'],
    [503, 'error'],
    [404, 'error'],
    [429, 'error'],
  ] as const)('backs off after a %i, 2 s doubling', async (status, shown) => {
    const { api, sync } = setup();
    api.pull.mockRejectedValue(httpError(status));
    await sync.start();
    expect(sync.status()).toBe(shown);
    expect(api.pull).toHaveBeenCalledTimes(1);

    await advance(RETRY_BASE_MS - 1);
    expect(api.pull).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(api.pull).toHaveBeenCalledTimes(2);
    await advance(2 * RETRY_BASE_MS - 1);
    expect(api.pull).toHaveBeenCalledTimes(2);
    await advance(1);
    expect(api.pull).toHaveBeenCalledTimes(3);
  });

  it('keeps the queue while the server fails, and sends it once it answers', async () => {
    const { api, sync, guests } = setup();
    await sync.start();
    api.push.mockRejectedValueOnce(httpError(503));
    await guests.patch('g1', { rsvp: 'confirmed' });
    await advance(SEND_DEBOUNCE_MS);
    expect(sync.status()).toBe('error');
    expect(sync.pendingCount()).toBe(1);

    await advance(RETRY_BASE_MS);
    expect(api.push).toHaveBeenCalledTimes(2);
    expect(api.push.mock.calls[1][0][0].opId).toBe(api.push.mock.calls[0][0][0].opId);
    expect(sync.pendingCount()).toBe(0);
    expect(sync.status()).toBe('synced');
  });

  it('resumes as soon as the network is back', async () => {
    const { api, sync } = setup();
    api.pull.mockRejectedValueOnce(httpError(0));
    await sync.start();
    expect(sync.status()).toBe('offline');

    window.dispatchEvent(new Event('online'));
    await settle();
    expect(api.pull).toHaveBeenCalledTimes(2);
    expect(sync.status()).toBe('synced');
  });

  it('does not call the API while the device says it is offline', async () => {
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { api, sync } = setup();
    await sync.start();
    expect(api.pull).not.toHaveBeenCalled();
    expect(sync.status()).toBe('offline');

    onLine.mockReturnValue(true);
    window.dispatchEvent(new Event('online'));
    await settle();
    expect(api.pull).toHaveBeenCalledTimes(1);
  });

  it('never polls while hidden, and syncs again when visible', async () => {
    const { api, sync } = setup();
    await sync.start();
    setVisibility('hidden');
    await advance(10 * POLL_MS);
    expect(api.pull).toHaveBeenCalledTimes(1);

    setVisibility('visible');
    await settle();
    expect(api.pull).toHaveBeenCalledTimes(2);
  });

  it('stops sending after a 401 and keeps the queue', async () => {
    const { api, sync, guests } = setup();
    await sync.start();
    api.push.mockRejectedValue(httpError(401));
    await guests.patch('g1', { rsvp: 'confirmed' });
    await advance(SEND_DEBOUNCE_MS);
    expect(sync.status()).toBe('error');
    expect(sync.pendingCount()).toBe(1);

    await advance(10 * POLL_MS);
    window.dispatchEvent(new Event('focus'));
    await settle();
    expect(api.push).toHaveBeenCalledTimes(1);
  });

  it('clears the copy, the queue and the conflicts on sign-out', async () => {
    const { api, sync, store, guests } = setup();
    api.pull.mockResolvedValueOnce(syncAnswer({ full: true, docs: { guest: [guest('g1')] } }));
    await sync.start();
    await guests.patch('g1', { rsvp: 'confirmed' });

    TestBed.inject(Identity).signOut();
    TestBed.tick();
    await settle();

    expect(store.docs('guest')()).toEqual([]);
    expect(sync.pendingCount()).toBe(0);
    const db = await openDB(DB_NAME);
    expect(await Promise.all(['docs', 'meta', 'queue', 'conflicts'].map(s => db.count(s)))).toEqual([0, 0, 0, 0]);
    db.close();

    await advance(10 * POLL_MS);
    expect(api.push).not.toHaveBeenCalled();
    expect(api.pull).toHaveBeenCalledTimes(1);
  });

  it('never loads the copy another identity left on the device', async () => {
    const other = TestBed.inject(LocalDb);
    await other.open('device-other');
    await other.apply({ docs: [{ kind: 'guest', doc: guest('g1') }], meta: { cursor: T1 } });
    TestBed.resetTestingModule();

    const { api, sync, store } = setup('device-1');
    await sync.start();
    expect(api.pull).toHaveBeenCalledWith(null);
    expect(store.docs('guest')()).toEqual([]);
  });

  it('replays the queue left from the last session of the same identity', async () => {
    const first = setup();
    await first.sync.start();
    first.api.push.mockRejectedValue(httpError(0));
    await first.guests.patch('g1', { rsvp: 'confirmed' });
    await advance(SEND_DEBOUNCE_MS);
    const opId = first.queue.ops()[0].op.opId;
    TestBed.resetTestingModule();

    const second = setup();
    await second.sync.start();
    expect(second.api.push.mock.calls[0][0].map(op => op.opId)).toEqual([opId]);
    expect(second.sync.pendingCount()).toBe(0);
  });

  it('keeps working from memory when IndexedDB is unavailable', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(indexedDB, 'open').mockImplementation(() => {
      throw new DOMException('private mode', 'InvalidStateError');
    });
    const { api, sync, guests } = setup();
    api.pull.mockResolvedValueOnce(syncAnswer({ full: true, docs: { guest: [guest('g1')] } }));
    await sync.start();
    expect(sync.persistent()).toBe(false);
    expect(ids(guests.guests())).toEqual(['g1']);

    await guests.patch('g1', { rsvp: 'confirmed' });
    expect(guests.get('g1')?.rsvp).toBe('confirmed');
    await advance(SEND_DEBOUNCE_MS);
    expect(api.push).toHaveBeenCalledTimes(1);
  });
});

describe('Sync.reload ("Atualizar dados")', () => {
  useFakeIndexedDb();

  beforeEach(() => {
    useSyncFakeTimers();
    visibility = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    vi.spyOn(Math, 'random').mockReturnValue(0);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** Started with g1 and g2 in the copy at cursor T1. */
  async function started() {
    const ctx = setup();
    ctx.api.pull.mockResolvedValueOnce(
      syncAnswer({ full: true, cursor: T1, docs: { guest: [guest('g1'), guest('g2')] } })
    );
    await ctx.sync.start();
    return ctx;
  }

  it('downloads the whole event again with no cursor and replaces the copy, on screen and on disk', async () => {
    const { api, sync, store, guests } = await started();
    api.pull.mockResolvedValueOnce(
      syncAnswer({ full: true, cursor: T2, docs: { guest: [guest('g1', { updatedAt: T2, name: 'Guest C' })] } })
    );

    expect(await sync.reload()).toBe(true);
    expect(api.pull).toHaveBeenLastCalledWith(null);
    expect(ids(guests.guests())).toEqual(['g1']); // g2 was gone from the server without a tombstone here
    expect(guests.get('g1')?.name).toBe('Guest C');
    expect(store.cursor()).toBe(T2);
    expect(TestBed.inject(Identity).signedIn()).toBe(true);
    const db = await openDB(DB_NAME);
    expect(await db.getAllKeys('docs')).toEqual(['guest:g1']);
    expect(await db.get('meta', 'cursor')).toBe(T2);
    db.close();

    await advance(POLL_MS);
    expect(api.pull).toHaveBeenLastCalledWith(T2, 'low'); // back to incremental polls
  });

  it('sends the waiting changes first, then downloads', async () => {
    const { api, sync, guests } = await started();
    await guests.patch('g1', { rsvp: 'confirmed' });
    api.pull.mockResolvedValueOnce(syncAnswer({ full: true, cursor: T2, docs: { guest: [guest('g1')] } }));

    expect(await sync.reload()).toBe(true);
    expect(api.push).toHaveBeenCalledTimes(1);
    expect(api.push.mock.invocationCallOrder[0]).toBeLessThan(api.pull.mock.invocationCallOrder[1]);
    expect(api.pull).toHaveBeenLastCalledWith(null);
    expect(sync.pendingCount()).toBe(0);
  });

  it('keeps the copy and the queue when the changes could not be sent', async () => {
    const { api, sync, guests } = await started();
    api.push.mockRejectedValue(httpError(503));
    await guests.patch('g1', { rsvp: 'confirmed' });

    expect(await sync.reload()).toBe(false);
    expect(sync.pendingCount()).toBe(1);
    expect(api.pull).toHaveBeenCalledTimes(1); // only the first sync of start()
    expect(ids(guests.guests())).toEqual(['g1', 'g2']);
    expect(guests.get('g1')?.rsvp).toBe('confirmed');
  });

  it('keeps the copy when the download fails, and the retries stay incremental', async () => {
    const { api, sync, guests } = await started();
    api.pull.mockRejectedValueOnce(httpError(503));

    expect(await sync.reload()).toBe(false);
    expect(api.pull).toHaveBeenLastCalledWith(null);
    expect(ids(guests.guests())).toEqual(['g1', 'g2']);

    await advance(RETRY_BASE_MS);
    expect(api.pull).toHaveBeenLastCalledWith(T1);
  });

  it('calls nothing while the device is offline', async () => {
    const { api, sync, guests } = await started();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));

    expect(await sync.reload()).toBe(false);
    expect(api.pull).toHaveBeenCalledTimes(1);
    expect(ids(guests.guests())).toEqual(['g1', 'g2']);
  });

  it('waits for a sync under way, then downloads everything', async () => {
    const { api, sync } = await started();
    let answer: (value: ReturnType<typeof syncAnswer>) => void = () => undefined;
    api.pull
      .mockImplementationOnce(() => new Promise(resolve => (answer = resolve)))
      .mockResolvedValueOnce(syncAnswer({ full: true, cursor: T2 }));
    await advance(POLL_MS); // the poll is now waiting for its answer
    const reloading = sync.reload();
    answer(syncAnswer({ cursor: T1 }));

    expect(await reloading).toBe(true);
    expect(api.pull.mock.calls.map(([since]) => since)).toEqual([null, T1, null]);
  });
});
