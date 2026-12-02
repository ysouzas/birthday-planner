import { TestBed } from '@angular/core/testing';

import { LocalDb } from '@core/local-db';
import { MutationQueue } from '@core/mutation-queue';
import { Store } from '@core/store';

import { eventDoc, guest, syncAnswer, T0, T1, T2, useFakeIndexedDb } from '../helpers/sync';

async function setup() {
  const db = TestBed.inject(LocalDb);
  const queue = TestBed.inject(MutationQueue);
  const store = TestBed.inject(Store);
  const snapshot = await db.open('device-1');
  store.restore(snapshot);
  queue.restore(snapshot);
  return { db, queue, store };
}

const names = (list: readonly { name: string }[]) => list.map(item => item.name);

describe('Store', () => {
  useFakeIndexedDb();

  it('replaces the copy on a full sync and keeps it on the device', async () => {
    const { db, store } = await setup();
    await store.applySync(syncAnswer({ full: true, docs: { guest: [guest('g1')] }, event: eventDoc() }), T1);
    await store.applySync(syncAnswer({ full: true, cursor: T2, docs: { guest: [guest('g2')] } }), T2);

    expect(
      store
        .docs('guest')()
        .map(g => g.id)
    ).toEqual(['g2']);
    expect(store.cursor()).toBe(T2);
    expect(store.syncedAt()).toBe(T2);
    expect(store.event()).toBeNull();
    const snapshot = await db.open('device-1');
    expect(snapshot.docs.map(d => d.doc.id)).toEqual(['g2']);
    expect(snapshot.cursor).toBe(T2);
  });

  it('merges an incremental sync, newer wins, and hides tombstones from the lists', async () => {
    const { db, store } = await setup();
    await store.applySync(
      syncAnswer({ full: true, docs: { guest: [guest('g1'), guest('g2', { updatedAt: T2 })] } }),
      T1
    );
    await store.applySync(
      syncAnswer({
        docs: {
          guest: [
            guest('g1', { updatedAt: T1, deletedAt: T1 }),
            guest('g2', { updatedAt: T1, name: 'Older' }),
            guest('g3', { updatedAt: T1 }),
          ],
        },
      }),
      T2
    );

    expect(
      store
        .docs('guest')()
        .map(g => g.id)
    ).toEqual(['g2', 'g3']);
    expect(store.doc('guest', 'g2')?.name).toBe('Guest g2');
    expect(store.doc('guest', 'g1')).toBeUndefined();
    const kept = (await db.open('device-1')).docs.find(d => d.doc.id === 'g1');
    expect(kept?.doc.deletedAt).toBe(T1); // the tombstone stays so an old version never comes back
  });

  it('shows a put, a patch and a delete at once, before the server answers', async () => {
    const { queue, store } = await setup();
    await store.applySync(syncAnswer({ full: true, docs: { guest: [guest('g1'), guest('g2')] } }), T1);

    await store.mutate('guest', 'g3', 'put', {
      name: 'Guest C',
      order: 3,
      ageGroup: 'child',
      rsvp: 'pending',
      affinityLevels: [],
    });
    await store.mutate('guest', 'g1', 'patch', { rsvp: 'confirmed' });
    await store.mutate('guest', 'g2', 'delete');

    expect(names(store.docs('guest')())).toEqual(['Guest g1', 'Guest C']);
    expect(store.doc('guest', 'g1')?.rsvp).toBe('confirmed');
    expect(store.isPending('guest', 'g1')).toBe(true);
    expect(queue.ops().map(e => [e.op.action, e.op.baseUpdatedAt])).toEqual([
      ['put', undefined],
      ['patch', T0],
      ['delete', T0],
    ]);
    expect(queue.ops()[2].op.fields).toBeUndefined();
  });

  it('never sends server-owned fields in a change', async () => {
    const { queue, store } = await setup();
    await store.mutate('guest', 'g1', 'patch', {
      rsvp: 'confirmed',
      updatedBy: 'Someone',
      updatedAt: T2,
      eventId: 'x',
    });
    expect(queue.ops()[0].op.fields).toEqual({ rsvp: 'confirmed' });
  });

  it('keeps waiting changes on top of a full sync', async () => {
    const { store } = await setup();
    await store.applySync(syncAnswer({ full: true, docs: { guest: [guest('g1')] } }), T1);
    await store.mutate('guest', 'g1', 'patch', { rsvp: 'confirmed' });
    await store.applySync(
      syncAnswer({ full: true, docs: { guest: [guest('g1', { updatedAt: T2, phone: '000' })] } }),
      T2
    );

    expect(store.doc('guest', 'g1')).toMatchObject({ rsvp: 'confirmed', phone: '000' });
  });

  it('replaces the optimistic doc with the server answer', async () => {
    const { queue, store } = await setup();
    await store.applySync(syncAnswer({ full: true, docs: { guest: [guest('g1')] } }), T1);
    await store.mutate('guest', 'g1', 'patch', { rsvp: 'confirmed' });
    const [entry] = await queue.take(1);
    const settled = await queue.settle([
      {
        opId: entry.op.opId,
        status: 'applied',
        doc: guest('g1', { rsvp: 'confirmed', updatedAt: T2, updatedBy: 'Guest B' }),
      },
    ]);
    await store.accept(settled.docs);

    expect(store.isPending('guest', 'g1')).toBe(false);
    expect(store.doc('guest', 'g1')).toMatchObject({ rsvp: 'confirmed', updatedAt: T2, updatedBy: 'Guest B' });
  });

  it('patches the single event doc', async () => {
    const { queue, store } = await setup();
    await store.applySync(syncAnswer({ full: true, event: eventDoc() }), T1);
    await store.mutate('event', 'anything', 'patch', { name: 'Party' });
    expect(store.event()?.name).toBe('Party');
    expect(queue.ops()[0].op).toMatchObject({ target: 'event', docId: 'event', baseUpdatedAt: T0 });

    await store.accept([{ target: 'event', doc: eventDoc({ name: 'Party', updatedAt: T2 }) }]);
    expect(store.event()?.updatedAt).toBe(T2);
  });

  it('forgets the copy in memory on reset', async () => {
    const { store } = await setup();
    await store.applySync(syncAnswer({ full: true, docs: { guest: [guest('g1')] } }), T1);
    store.reset();
    expect(store.docs('guest')()).toEqual([]);
    expect(store.cursor()).toBeNull();
    expect(store.loaded()).toBe(false);
  });
});
