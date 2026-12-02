// IndexedDB classes (IDBRequest, IDBKeyRange...) on globalThis, as idb expects in a browser.
import 'fake-indexeddb/auto';

import { HttpErrorResponse } from '@angular/common/http';
import { IDBFactory } from 'fake-indexeddb';
import { vi } from 'vitest';

import { SyncApi } from '@core/sync-api';

import type { Provider } from '@angular/core';
import type { AffinityGroup, EventDoc, Guest, Id } from '@shared/models';
import type { MutationOp, MutationResult, MutationsResponse, SyncResponse } from '@shared/sync';

/** A clean in-memory IndexedDB for every test of the spec (no state leaks between tests). */
export function useFakeIndexedDb(): void {
  beforeEach(() => {
    globalThis.indexedDB = new IDBFactory();
  });
}

/** Node's setImmediate (fake-indexeddb runs on it; the specs never fake it). Not in the DOM typings. */
const nextMacrotask = (): Promise<void> =>
  new Promise(done => (globalThis as unknown as { setImmediate: (fn: () => void) => void }).setImmediate(done));

/** Lets pending IndexedDB requests and promise chains finish. */
export async function settle(rounds = 30): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    await nextMacrotask();
  }
}

/** Lets IndexedDB and promises run until the condition holds (fails after maxRounds). */
export async function until(done: () => boolean, maxRounds = 5000): Promise<void> {
  for (let i = 0; i < maxRounds && !done(); i++) {
    await nextMacrotask();
  }
  if (!done()) {
    throw new Error('Condition not reached');
  }
}

/** Fake timers that leave setImmediate (and so fake-indexeddb) real. */
export function useSyncFakeTimers(): void {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
}

export const T0 = '2026-01-01T10:00:00.000Z';
export const T1 = '2026-01-01T11:00:00.000Z';
export const T2 = '2026-01-01T12:00:00.000Z';

/** A fictitious guest as the server stores it. */
export function guest(id: Id, overrides: Partial<Guest> = {}): Guest {
  return {
    id,
    eventId: 'party-1',
    updatedAt: T0,
    updatedBy: 'Guest A',
    order: 1,
    name: `Guest ${id}`,
    ageGroup: 'adult',
    rsvp: 'pending',
    affinityLevels: [],
    ...overrides,
  };
}

/** A fictitious family box as the server stores it. */
export function affinityGroup(id: Id, overrides: Partial<AffinityGroup> = {}): AffinityGroup {
  return {
    id,
    eventId: 'party-1',
    updatedAt: T0,
    updatedBy: 'Guest A',
    order: 1,
    name: `Família ${id}`,
    links: [],
    ...overrides,
  };
}

export function eventDoc(overrides: Partial<EventDoc> = {}): EventDoc {
  return {
    id: 'event',
    eventId: 'party-1',
    updatedAt: T0,
    updatedBy: 'Guest A',
    name: 'Festa de 1 ano',
    headcountBasis: 'confirmedAndPending',
    affinityLabels: [],
    tableLayout: 'separate',
    wildcardMode: 'fill-then-group',
    defaultTableCapacity: 10,
    tableCapacityConfirmed: false,
    infantTakesSeat: false,
    ...overrides,
  };
}

/** A `GET /api/sync` answer; kinds left out are empty. */
export function syncAnswer(
  overrides: Omit<Partial<SyncResponse>, 'docs'> & { docs?: Partial<SyncResponse['docs']> } = {}
): SyncResponse {
  const { docs, ...rest } = overrides;
  return {
    cursor: T1,
    full: false,
    event: null,
    ...rest,
    docs: { guest: [], budget: [], task: [], table: [], group: [], ...docs },
  };
}

/** Every op answered `applied`, with the doc the server would store. */
export function appliedAll(ops: readonly MutationOp[], updatedAt = T2): MutationsResponse {
  return {
    now: updatedAt,
    results: ops.map((op): MutationResult => ({
      opId: op.opId,
      status: 'applied',
      doc: guest(op.docId, {
        ...(op.fields as Partial<Guest>),
        updatedAt,
        ...(op.action === 'delete' && { deletedAt: updatedAt }),
      }),
    })),
  };
}

export const httpError = (status: number): HttpErrorResponse =>
  new HttpErrorResponse({ status, statusText: 'Error', url: '/api/sync' });

/** SyncApi replaced by mocks: answers an empty incremental sync and applies every op unless a test says otherwise. */
export function fakeSyncApi() {
  const api = {
    pull: vi.fn<(since: string | null) => Promise<SyncResponse>>().mockResolvedValue(syncAnswer()),
    push: vi.fn<(ops: readonly MutationOp[]) => Promise<MutationsResponse>>(ops => Promise.resolve(appliedAll(ops))),
  };
  const providers: Provider[] = [{ provide: SyncApi, useValue: api }];
  return { api, providers };
}
