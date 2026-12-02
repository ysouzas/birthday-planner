import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@azure/data-tables', () => import('../support/fake-tables.js'));

import { incrementalSince, MAX_SYNC_DOCS_PER_KIND, sync } from '../../src/app/docs/sync.js';
import { resetClock, setClock } from '../../src/lib/clock.js';
import { docsDeps } from '../../src/lib/docs.js';
import {
  budget,
  eventDoc,
  guest,
  IMPORTED_AT,
  partyTable,
  seedBudget,
  seedEvent,
  seedGuest,
  seedRow,
  task,
  TABLE_OF,
} from '../support/docs.js';
import { resetStore, rows } from '../support/fake-tables.js';

const NOW = Date.parse('2026-12-02T10:00:00.000Z');
const DAY = 24 * 60 * 60_000;

describe('app/docs sync', () => {
  beforeEach(() => {
    process.env['STORAGE_CONNECTION_STRING'] = 'UseDevelopmentStorage=true';
    delete process.env['EVENT_ID'];
    resetStore();
    setClock(() => NOW);
  });

  afterEach(() => resetClock());

  it('reads rows in the exact production layout (doc, updatedAt, deletedAt; no stamps)', async () => {
    seedGuest(guest('g01', { partnerId: 'g02' }));
    seedGuest(guest('g02', { partnerId: 'g01' }));
    seedBudget(budget('b01'));
    seedRow(TABLE_OF.task, task('t01'));
    seedRow(TABLE_OF.table, partyTable('m01'));
    seedEvent(eventDoc());
    expect(Object.keys(rows('Guests')[0] ?? {}).sort()).toEqual(['doc', 'partitionKey', 'rowKey', 'updatedAt']);

    const answer = await sync(docsDeps(), undefined);

    expect(answer.full).toBe(true);
    expect(answer.cursor).toBe(IMPORTED_AT);
    expect(answer.event).toEqual(eventDoc());
    expect(answer.docs.guest).toEqual([guest('g01', { partnerId: 'g02' }), guest('g02', { partnerId: 'g01' })]);
    expect(answer.docs.budget).toEqual([budget('b01')]);
    expect(answer.docs.task).toEqual([task('t01')]);
    expect(answer.docs.table).toEqual([partyTable('m01')]);
    expect(answer.docs.guest[0]).toMatchObject({ updatedBy: 'Import', eventId: 'party-1' });
  });

  it('answers only what changed after the cursor, with tombstones, and the event only when it changed', async () => {
    seedEvent(eventDoc());
    seedGuest(guest('g01'));
    seedGuest(guest('g02', { updatedAt: '2026-12-01T09:00:00.000Z' }));
    seedGuest(guest('g03', { updatedAt: '2026-12-01T10:00:00.000Z', deletedAt: '2026-12-01T10:00:00.000Z' }));

    const answer = await sync(docsDeps(), '2026-12-01T08:00:00.000Z');

    expect(answer.full).toBe(false);
    expect(answer.event).toBeNull();
    expect(answer.docs.guest.map(doc => [doc.id, doc.deletedAt])).toEqual([
      ['g02', undefined],
      ['g03', '2026-12-01T10:00:00.000Z'],
    ]);
    expect(answer.cursor).toBe('2026-12-01T10:00:00.000Z');

    const next = await sync(docsDeps(), answer.cursor);
    expect(next.docs.guest).toEqual([]);
    expect(next.cursor).toBe(answer.cursor);
  });

  it('sends the event when it changed after the cursor', async () => {
    seedEvent(eventDoc({ updatedAt: '2026-12-01T11:00:00.000Z' }));
    const answer = await sync(docsDeps(), '2026-12-01T10:00:00.000Z');
    expect(answer.event?.updatedAt).toBe('2026-12-01T11:00:00.000Z');
    expect(answer.cursor).toBe('2026-12-01T11:00:00.000Z');
  });

  it('turns an invalid, future or too old cursor into a full sync', () => {
    expect(incrementalSince(undefined, NOW)).toBeNull();
    expect(incrementalSince('yesterday', NOW)).toBeNull();
    expect(incrementalSince(new Date(NOW + DAY).toISOString(), NOW)).toBeNull();
    expect(incrementalSince(new Date(NOW - 8 * DAY).toISOString(), NOW)).toBeNull();
    expect(incrementalSince('2026-12-01T10:00:00Z', NOW)).toBe('2026-12-01T10:00:00.000Z');
  });

  it('leaves tombstones older than the trash out of a full sync, keeps the recent ones', async () => {
    seedGuest(guest('old', { deletedAt: new Date(NOW - 8 * DAY).toISOString() }));
    seedGuest(guest('new', { deletedAt: new Date(NOW - DAY).toISOString() }));
    const answer = await sync(docsDeps(), 'not-a-date');
    expect(answer.full).toBe(true);
    expect(answer.docs.guest.map(doc => doc.id)).toEqual(['new']);
  });

  it('answers the epoch as the cursor of an empty full sync, and a null event when none is stored', async () => {
    const answer = await sync(docsDeps(), undefined);
    expect(answer).toEqual({
      cursor: '1970-01-01T00:00:00.000Z',
      full: true,
      event: null,
      docs: { guest: [], budget: [], task: [], table: [], group: [] },
    });
  });

  const seedGuests = (count: number, updatedAt: string, prefix: string) => {
    for (let i = 0; i < count; i++) {
      seedGuest(guest(`${prefix}${String(i).padStart(5, '0')}`, { updatedAt }));
    }
  };

  it('caps each kind and keeps the cursor before what was left out', async () => {
    const extra = 5;
    seedGuests(MAX_SYNC_DOCS_PER_KIND, '2026-12-01T10:00:00.000Z', 'a');
    seedGuests(extra, '2026-12-01T10:30:00.000Z', 'b');
    seedBudget(budget('b01', { updatedAt: '2026-12-01T11:00:00.000Z' }));
    const answer = await sync(docsDeps(), '2026-12-01T09:00:00.000Z');
    expect(answer.docs.guest).toHaveLength(MAX_SYNC_DOCS_PER_KIND);
    expect(answer.docs.budget).toHaveLength(1);
    expect(answer.cursor).toBe('2026-12-01T10:00:00.000Z');
    const next = await sync(docsDeps(), answer.cursor);
    expect(next.docs.guest).toHaveLength(extra);
    expect(next.cursor).toBe('2026-12-01T11:00:00.000Z');
  });

  it('never cuts inside one instant (an import writes many docs at once)', async () => {
    seedGuests(MAX_SYNC_DOCS_PER_KIND + 5, '2026-12-01T10:00:00.000Z', 'a');
    const answer = await sync(docsDeps(), '2026-12-01T09:00:00.000Z');
    expect(answer.docs.guest).toHaveLength(MAX_SYNC_DOCS_PER_KIND + 5);
    expect(answer.cursor).toBe('2026-12-01T10:00:00.000Z');
  });

  it('reads the partition of the EVENT_ID setting only', async () => {
    seedGuest(guest('g01'));
    process.env['EVENT_ID'] = 'party-2';
    expect((await sync(docsDeps(), undefined)).docs.guest).toEqual([]);
    process.env['EVENT_ID'] = "bad'id";
    expect(() => docsDeps()).toThrow('EVENT_ID');
  });
});
