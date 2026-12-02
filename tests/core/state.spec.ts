import { TestBed } from '@angular/core/testing';

import { BudgetsState } from '@core/budgets-state';
import { EventState } from '@core/event-state';
import { GuestsState } from '@core/guests-state';
import { LocalDb } from '@core/local-db';
import { MutationQueue } from '@core/mutation-queue';
import { Store } from '@core/store';
import { TablesState } from '@core/tables-state';
import { TasksState } from '@core/tasks-state';

import { eventDoc, guest, syncAnswer, T1, useFakeIndexedDb } from '../helpers/sync';

import type { PartyTable, Task } from '@shared/models';

async function setup() {
  const snapshot = await TestBed.inject(LocalDb).open('device-1');
  TestBed.inject(Store).restore(snapshot);
  TestBed.inject(MutationQueue).restore(snapshot);
  return { store: TestBed.inject(Store), queue: TestBed.inject(MutationQueue) };
}

const base = { eventId: 'party-1', updatedAt: T1, updatedBy: 'Guest A' };

describe('state services', () => {
  useFakeIndexedDb();

  it('GuestsState lists guests in their order and writes through the queue', async () => {
    const { store, queue } = await setup();
    await store.applySync(
      syncAnswer({ full: true, docs: { guest: [guest('b', { order: 2 }), guest('a', { order: 1 })] } }),
      T1
    );
    const guests = TestBed.inject(GuestsState);
    expect(guests.guests().map(g => g.id)).toEqual(['a', 'b']);

    const id = await guests.put({ order: 0, name: 'Guest C', ageGroup: 'adult', rsvp: 'pending', affinityLevels: [] });
    await guests.patch('a', { rsvp: 'confirmed' });
    await guests.remove('b');

    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(guests.guests().map(g => g.id)).toEqual([id, 'a']);
    expect(guests.get('a')?.rsvp).toBe('confirmed');
    expect(guests.get('b')).toBeUndefined();
    expect(guests.isPending('a')).toBe(true);
    expect(queue.ops().map(e => e.op.action)).toEqual(['put', 'patch', 'delete']);
  });

  it('TasksState and TablesState sort by order; BudgetsState lists budgets', async () => {
    const { store } = await setup();
    const task = (id: string, order: number): Task => ({
      ...base,
      id,
      order,
      title: id,
      dueDate: null,
      assignee: null,
      done: false,
    });
    const table = (id: string, order: number): PartyTable => ({ ...base, id, order, name: id, capacity: 10 });
    await store.applySync(
      syncAnswer({
        full: true,
        docs: { task: [task('t2', 2), task('t1', 1)], table: [table('m2', 2), table('m1', 1)] },
      }),
      T1
    );
    expect(
      TestBed.inject(TasksState)
        .tasks()
        .map(t => t.id)
    ).toEqual(['t1', 't2']);
    expect(
      TestBed.inject(TablesState)
        .tables()
        .map(t => t.id)
    ).toEqual(['m1', 'm2']);
    expect(TestBed.inject(BudgetsState).budgets()).toEqual([]);
  });

  it('EventState reads and patches the event doc', async () => {
    const { store, queue } = await setup();
    const event = TestBed.inject(EventState);
    expect(event.event()).toBeNull();
    await store.applySync(syncAnswer({ full: true, event: eventDoc() }), T1);
    await event.patch({ defaultTableCapacity: 8 });
    expect(event.event()?.defaultTableCapacity).toBe(8);
    expect(event.isPending()).toBe(true);
    expect(queue.ops()[0].op).toMatchObject({ target: 'event', docId: 'event', action: 'patch' });
  });
});
