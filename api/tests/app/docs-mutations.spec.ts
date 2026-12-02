import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@azure/data-tables', () => import('../support/fake-tables.js'));

import { applyMutations } from '../../src/app/docs/mutations.js';
import { writtenRow } from '../../src/app/docs/rows.js';
import { resetClock, setClock } from '../../src/lib/clock.js';
import { docsDeps } from '../../src/lib/docs.js';
import { MAX_REMEMBERED_OPS } from '../../src/app/docs/fields.js';
import {
  ADMIN,
  affinityGroup,
  budget,
  DEVICE_A,
  DEVICE_B,
  eventDoc,
  guest,
  IMPORTED_AT,
  seedBudget,
  seedEvent,
  seedGroup,
  seedGuest,
} from '../support/docs.js';
import { failNext, resetStore, RestError, rows } from '../support/fake-tables.js';

import type { Caller } from '../../src/app/access/ports.js';
import type { MutationOp, MutationResult } from '../../src/shared/sync.js';

const START = Date.parse('2026-12-02T10:00:00.000Z');
const SECOND = 1000;

describe('app/docs mutations', () => {
  let clock = START;
  let ops = 0;

  beforeEach(() => {
    process.env['STORAGE_CONNECTION_STRING'] = 'UseDevelopmentStorage=true';
    resetStore();
    clock = START;
    ops = 0;
    setClock(() => clock);
  });

  afterEach(() => resetClock());

  const op = (fields: Partial<MutationOp>): MutationOp => ({
    opId: `op-${++ops}`,
    target: 'guest',
    docId: 'g01',
    action: 'patch',
    ...fields,
  });

  /** Applies the ops one second later than the previous call, as `caller`. */
  async function apply(caller: Caller, ...list: unknown[]): Promise<MutationResult[]> {
    clock += SECOND;
    return (await applyMutations(docsDeps(), list, caller)).results;
  }

  const one = async (caller: Caller, mutation: unknown) => (await apply(caller, mutation))[0];
  const stored = async (id: string) => (await docsDeps().docs.guest.get(id))?.doc;
  const at = (seconds: number) => new Date(START + seconds * SECOND).toISOString();

  describe('put', () => {
    it('creates by client id with defaults, server bookkeeping and the caller as author', async () => {
      const result = await one(
        DEVICE_A,
        op({ action: 'put', fields: { name: 'Guest A', ageGroup: 'adult', rsvp: 'pending', updatedBy: 'Someone' } })
      );
      expect(result).toEqual({
        opId: 'op-1',
        status: 'applied',
        doc: {
          id: 'g01',
          eventId: 'party-1',
          updatedAt: at(1),
          updatedBy: 'Guest A',
          name: 'Guest A',
          ageGroup: 'adult',
          rsvp: 'pending',
          order: 0,
          affinityLevels: [],
        },
      });
      expect(await stored('g01')).toEqual(result?.doc);
    });

    it('is idempotent: a replay or the same content again writes nothing', async () => {
      const put = op({ action: 'put', fields: { name: 'Guest A', ageGroup: 'adult', rsvp: 'pending' } });
      await one(DEVICE_A, put);
      const replay = await one(DEVICE_A, put);
      expect(replay).toMatchObject({ status: 'applied', doc: { updatedAt: at(1) } });
      const again = await one(DEVICE_A, { ...put, opId: 'other' });
      expect(again).toMatchObject({ status: 'applied', doc: { updatedAt: at(1) } });
      expect(rows('Guests')).toHaveLength(1);
    });

    it('takes a put on an existing doc as a patch of the fields it sent', async () => {
      seedGuest(guest('g01', { phone: '000' }));
      const result = await one(
        DEVICE_A,
        op({ action: 'put', fields: { name: 'Guest A', ageGroup: 'adult', rsvp: 'confirmed' } })
      );
      expect(result).toMatchObject({ status: 'conflict' });
      const based = await one(
        DEVICE_A,
        op({
          action: 'put',
          baseUpdatedAt: IMPORTED_AT,
          fields: { name: 'Guest A', ageGroup: 'adult', rsvp: 'confirmed' },
        })
      );
      expect(based).toMatchObject({ status: 'applied', doc: { rsvp: 'confirmed', phone: '000', name: 'Guest A' } });
    });

    it('refuses a new doc without its required fields', async () => {
      const result = await one(DEVICE_A, op({ action: 'put', fields: { ageGroup: 'adult', rsvp: 'pending' } }));
      expect(result).toEqual({
        opId: 'op-1',
        status: 'refused',
        error: { code: 'field-invalid', params: { field: 'name' } },
      });
      expect(rows('Guests')).toHaveLength(0);
    });

    it('creates the event and a chosen budget through chooseBudget', async () => {
      seedBudget(budget('b01', { status: 'chosen' }));
      const created = await one(
        DEVICE_A,
        op({
          target: 'budget',
          docId: 'b02',
          action: 'put',
          fields: {
            category: 'venue',
            vendor: 'Venue B',
            title: 'Option 2',
            status: 'chosen',
            pricingMode: 'fixed',
            fixedAmount: 900,
          },
        })
      );
      expect(created).toMatchObject({ status: 'applied', doc: { status: 'chosen' } });
      expect((await docsDeps().docs.budget.get('b01'))?.doc.status).toBe('received');
      const event = await one(
        ADMIN,
        op({ target: 'event', docId: 'event', action: 'put', fields: { name: 'Festa de 1 ano' } })
      );
      expect(event).toMatchObject({ status: 'applied', doc: { id: 'event', defaultTableCapacity: 10 } });
    });
  });

  describe('patch and the per-field merge', () => {
    beforeEach(() => seedGuest(guest('g01')));

    it('merges different fields changed by two devices on the same base', async () => {
      const first = await one(DEVICE_A, op({ baseUpdatedAt: IMPORTED_AT, fields: { rsvp: 'confirmed' } }));
      const second = await one(DEVICE_B, op({ baseUpdatedAt: IMPORTED_AT, fields: { phone: '123' } }));
      expect(first?.status).toBe('applied');
      expect(second).toMatchObject({
        status: 'applied',
        doc: { rsvp: 'confirmed', phone: '123', updatedBy: 'Guest B' },
      });
    });

    it('answers a conflict for the same field changed to another value, and writes nothing of that op', async () => {
      await one(DEVICE_A, op({ baseUpdatedAt: IMPORTED_AT, fields: { rsvp: 'confirmed' } }));
      const clash = await one(DEVICE_B, op({ baseUpdatedAt: IMPORTED_AT, fields: { rsvp: 'declined', phone: '123' } }));
      expect(clash).toEqual({
        opId: 'op-2',
        status: 'conflict',
        doc: expect.objectContaining({ rsvp: 'confirmed' }),
        conflicts: [{ field: 'rsvp', mine: 'declined', server: 'confirmed', serverBy: 'Guest A', serverAt: at(1) }],
      });
      expect(await stored('g01')).toMatchObject({ rsvp: 'confirmed' });
      expect(await stored('g01')).not.toHaveProperty('phone');
    });

    it('is no conflict when both set the same value, or when the base already saw the change', async () => {
      await one(DEVICE_A, op({ baseUpdatedAt: IMPORTED_AT, fields: { rsvp: 'confirmed' } }));
      expect((await one(DEVICE_B, op({ baseUpdatedAt: IMPORTED_AT, fields: { rsvp: 'confirmed' } })))?.status).toBe(
        'applied'
      );
      expect((await one(DEVICE_B, op({ baseUpdatedAt: at(1), fields: { rsvp: 'declined' } })))?.status).toBe('applied');
    });

    it("lets a device's later queued op win over its own earlier change", async () => {
      await one(DEVICE_A, op({ baseUpdatedAt: IMPORTED_AT, fields: { rsvp: 'confirmed' } }));
      const later = await one(DEVICE_A, op({ baseUpdatedAt: IMPORTED_AT, fields: { rsvp: 'declined' } }));
      expect(later).toMatchObject({ status: 'applied', doc: { rsvp: 'declined' } });
    });

    it('treats every field of a production row (no stamps) as changed at its updatedAt, by Import', async () => {
      const stale = await one(
        DEVICE_A,
        op({ baseUpdatedAt: '2026-11-01T00:00:00.000Z', fields: { rsvp: 'confirmed' } })
      );
      expect(stale).toMatchObject({
        status: 'conflict',
        conflicts: [{ field: 'rsvp', serverBy: 'Import', serverAt: IMPORTED_AT }],
      });
      await one(DEVICE_A, op({ baseUpdatedAt: IMPORTED_AT, fields: { rsvp: 'confirmed' } }));
      const row = rows('Guests')[0] ?? {};
      expect(Object.keys(row).sort()).toEqual([
        'appliedOps',
        'doc',
        'fieldUpdatedAt',
        'partitionKey',
        'rowKey',
        'updatedAt',
      ]);
      expect(JSON.parse(String(row['doc']))).not.toHaveProperty('fieldUpdatedAt');
      const stamps = JSON.parse(String(row['fieldUpdatedAt']));
      expect(stamps.rsvp).toEqual({ at: at(2), by: 'Guest A', deviceId: 'dev-a' });
      expect(stamps.name).toEqual({ at: IMPORTED_AT, by: 'Import' });
      expect(stamps.phone).toEqual({ at: IMPORTED_AT, by: 'Import' });
      // A field never set before is not a conflict for an older copy.
      expect((await one(DEVICE_B, op({ baseUpdatedAt: IMPORTED_AT, fields: { phone: '123' } })))?.status).toBe(
        'applied'
      );
    });

    it('answers a replayed opId as applied without writing again', async () => {
      const first = op({ baseUpdatedAt: IMPORTED_AT, fields: { rsvp: 'confirmed' } });
      await one(DEVICE_A, first);
      await one(DEVICE_B, op({ baseUpdatedAt: at(1), fields: { rsvp: 'declined' } }));
      const replay = await one(DEVICE_A, first);
      expect(replay).toMatchObject({ opId: first.opId, status: 'applied', doc: { rsvp: 'declined' } });
      expect((await stored('g01'))?.rsvp).toBe('declined');
    });

    it(`remembers the last ${MAX_REMEMBERED_OPS} opIds of a doc`, async () => {
      for (let i = 0; i < MAX_REMEMBERED_OPS + 2; i++) {
        await one(DEVICE_A, op({ baseUpdatedAt: IMPORTED_AT, fields: { order: i + 2 } }));
      }
      const remembered = JSON.parse(String(rows('Guests')[0]?.['appliedOps']));
      expect(remembered).toHaveLength(MAX_REMEMBERED_OPS);
      expect(remembered.at(-1)).toBe(`op-${MAX_REMEMBERED_OPS + 2}`);
    });

    it('retries a write that lost the race (stale etag), and gives up after three tries', async () => {
      failNext('Guests', 'submitTransaction', new RestError('stale', 412));
      expect((await one(DEVICE_A, op({ baseUpdatedAt: IMPORTED_AT, fields: { rsvp: 'confirmed' } })))?.status).toBe(
        'applied'
      );
      for (let i = 0; i < 3; i++) {
        failNext('Guests', 'submitTransaction', new RestError('stale', 412));
      }
      const busy = await one(DEVICE_A, op({ baseUpdatedAt: at(1), fields: { rsvp: 'declined' } }));
      expect(busy).toMatchObject({ status: 'refused', error: { code: 'doc-busy' } });
    });

    it('refuses invalid fields, a missing base, and missing or deleted docs', async () => {
      seedGuest(guest('gone', { deletedAt: IMPORTED_AT }));
      const results = await apply(
        DEVICE_A,
        op({ baseUpdatedAt: IMPORTED_AT, fields: { rsvp: 'maybe' } }),
        op({ fields: { rsvp: 'confirmed' } }),
        op({ docId: 'nope', baseUpdatedAt: IMPORTED_AT, fields: { rsvp: 'confirmed' } }),
        op({ docId: 'gone', baseUpdatedAt: IMPORTED_AT, fields: { rsvp: 'confirmed' } }),
        { opId: 'x', target: 'nobody', docId: 'g01', action: 'patch', fields: {} },
        'not an op',
        op({ baseUpdatedAt: IMPORTED_AT, fields: { rsvp: 'confirmed' } })
      );
      expect(results.map(result => [result.status, result.error?.code, result.error?.params?.['field']])).toEqual([
        ['refused', 'field-invalid', 'rsvp'],
        ['refused', 'field-invalid', 'baseUpdatedAt'],
        ['refused', 'doc-not-found', undefined],
        ['refused', 'doc-deleted', undefined],
        ['refused', 'field-invalid', 'ops[4].target'],
        ['refused', 'field-invalid', 'ops[5]'],
        ['applied', undefined, undefined],
      ]);
      expect(results[5]?.opId).toBe('');
    });

    it('never takes server bookkeeping from a patch', async () => {
      const result = await one(
        DEVICE_A,
        op({
          baseUpdatedAt: IMPORTED_AT,
          fields: { rsvp: 'confirmed', updatedBy: 'Someone', eventId: 'x', deletedAt: at(0) },
        })
      );
      expect(result?.doc).toMatchObject({ updatedBy: 'Guest A', eventId: 'party-1' });
      expect(result?.doc).not.toHaveProperty('deletedAt');
    });
  });

  describe('couples, choices and links', () => {
    it('pairs both sides at once and unpairs the former partner', async () => {
      seedGuest(guest('g01', { partnerId: 'g03' }));
      seedGuest(guest('g02'));
      seedGuest(guest('g03', { partnerId: 'g01' }));
      const result = await one(DEVICE_A, op({ baseUpdatedAt: IMPORTED_AT, fields: { partnerId: 'g02' } }));
      expect(result).toMatchObject({ status: 'applied', doc: { partnerId: 'g02' } });
      expect((await stored('g02'))?.partnerId).toBe('g01');
      expect(await stored('g03')).not.toHaveProperty('partnerId');

      await one(DEVICE_A, op({ baseUpdatedAt: at(1), fields: { partnerId: null } }));
      expect(await stored('g01')).not.toHaveProperty('partnerId');
      expect(await stored('g02')).not.toHaveProperty('partnerId');
    });

    it('refuses a couple with a child, and a child with a partner or children', async () => {
      seedGuest(guest('g01', { partnerId: 'g02' }));
      seedGuest(guest('g02', { partnerId: 'g01' }));
      seedGuest(guest('c01', { ageGroup: 'child', parentIds: ['g01'] }));
      const results = await apply(
        DEVICE_A,
        op({ baseUpdatedAt: IMPORTED_AT, fields: { partnerId: 'c01' } }),
        op({ baseUpdatedAt: IMPORTED_AT, fields: { ageGroup: 'child' } }),
        op({ docId: 'c01', baseUpdatedAt: IMPORTED_AT, fields: { parentIds: ['c01'] } })
      );
      expect(results.map(result => result.error?.code)).toEqual([
        'guest-partner-invalid',
        'guest-partner-invalid',
        'guest-parent-invalid',
      ]);
    });

    it('an adult may have parents; the crew may not, and a parent is never the partner', async () => {
      seedGuest(guest('g01', { partnerId: 'g02' }));
      seedGuest(guest('g02', { partnerId: 'g01' }));
      seedGuest(guest('a03'));
      seedGuest(guest('s01', { ageGroup: 'staff' }));
      const results = await apply(
        DEVICE_A,
        op({ docId: 'a03', baseUpdatedAt: IMPORTED_AT, fields: { parentIds: ['g01', 'g02'] } }),
        op({ docId: 's01', baseUpdatedAt: IMPORTED_AT, fields: { parentIds: ['g01'] } }),
        op({ baseUpdatedAt: IMPORTED_AT, fields: { parentIds: ['g02'] } }),
        op({ baseUpdatedAt: IMPORTED_AT, fields: { parentIds: ['a03'] } }),
        op({ baseUpdatedAt: IMPORTED_AT, fields: { partnerId: 'a03' } })
      );
      expect(results.map(result => result.error?.code)).toEqual([
        undefined,
        'guest-parents-staff',
        'guest-parent-partner',
        'guest-parent-cycle',
        'guest-parent-partner',
      ]);
      expect((await stored('a03'))?.parentIds).toEqual(['g01', 'g02']);
    });

    it('writes neither side when one side moved under it (retry, then refused)', async () => {
      seedGuest(guest('g01'));
      seedGuest(guest('g02'));
      for (let i = 0; i < 3; i++) {
        failNext('Guests', 'submitTransaction', new RestError('stale', 412));
      }
      const result = await one(DEVICE_A, op({ baseUpdatedAt: IMPORTED_AT, fields: { partnerId: 'g02' } }));
      expect(result?.error?.code).toBe('doc-busy');
      expect(await stored('g01')).not.toHaveProperty('partnerId');
      expect(await stored('g02')).not.toHaveProperty('partnerId');
    });

    it('chooses a budget and demotes the previous choice of the category', async () => {
      seedBudget(budget('b01', { status: 'chosen' }));
      seedBudget(budget('b02'));
      seedBudget(budget('b03', { category: 'cake', status: 'chosen' }));
      const result = await one(
        DEVICE_A,
        op({ target: 'budget', docId: 'b02', baseUpdatedAt: IMPORTED_AT, fields: { status: 'chosen' } })
      );
      expect(result).toMatchObject({ status: 'applied', doc: { status: 'chosen' } });
      const statuses = (await docsDeps().docs.budget.listAll()).map(row => [row.doc.id, row.doc.status]).sort();
      expect(statuses).toEqual([
        ['b01', 'received'],
        ['b02', 'chosen'],
        ['b03', 'chosen'],
      ]);
    });

    it('refuses a budget that breaks its own rules', async () => {
      seedBudget(budget('b01'));
      const result = await one(
        DEVICE_A,
        op({ target: 'budget', docId: 'b01', baseUpdatedAt: IMPORTED_AT, fields: { pricingMode: 'perPerson' } })
      );
      expect(result?.error?.code).toBe('budget-tier-required');
    });

    it('patches the event with the event readers', async () => {
      seedEvent(eventDoc());
      const results = await apply(
        ADMIN,
        op({ target: 'event', docId: 'event', baseUpdatedAt: IMPORTED_AT, fields: { defaultTableCapacity: 8 } }),
        op({ target: 'event', docId: 'event', baseUpdatedAt: IMPORTED_AT, fields: { tableLayout: 'circle' } }),
        op({ target: 'event', docId: 'event', action: 'delete' }),
        op({ target: 'event', docId: 'other', action: 'delete' })
      );
      expect(results.map(result => result.error?.code ?? result.status)).toEqual([
        'applied',
        'field-invalid',
        'event-not-deletable',
        'field-invalid',
      ]);
      expect((await docsDeps().event.get())?.doc.defaultTableCapacity).toBe(8);
    });

    it('refuses every event op from a user device and still applies the rest of the batch', async () => {
      seedEvent(eventDoc());
      seedGuest(guest('g01'));
      const results = await apply(
        DEVICE_A,
        op({ target: 'event', docId: 'event', baseUpdatedAt: IMPORTED_AT, fields: { tableLayout: 'rows' } }),
        op({ docId: 'g01', baseUpdatedAt: IMPORTED_AT, fields: { rsvp: 'confirmed' } }),
        op({
          target: 'event',
          docId: 'event',
          action: 'put',
          fields: { name: 'Festa de 1 ano', infantTakesSeat: true },
        }),
        op({ target: 'event', docId: 'event', action: 'delete' })
      );
      expect(results.map(result => result.error?.code ?? result.status)).toEqual([
        'event-admin-only',
        'applied',
        'event-admin-only',
        'event-admin-only',
      ]);
      expect(results[0]).toEqual({ opId: 'op-1', status: 'refused', error: { code: 'event-admin-only' } });
      expect((await docsDeps().event.get())?.doc).toEqual(eventDoc());
      expect((await stored('g01'))?.rsvp).toBe('confirmed');
    });

    it('takes the role from the caller only, whatever the op carries', async () => {
      const results = await apply(
        DEVICE_A,
        {
          ...op({ target: 'event', docId: 'event', action: 'put', fields: { name: 'Festa de 1 ano' } }),
          role: 'admin',
        },
        op({
          target: 'event',
          docId: 'event',
          action: 'put',
          fields: { name: 'Festa de 1 ano', role: 'admin', updatedBy: 'Admin A' },
        })
      );
      expect(results.map(result => result.error?.code)).toEqual(['event-admin-only', 'event-admin-only']);
      expect(await docsDeps().event.get()).toBeNull();
    });
  });

  describe('delete', () => {
    it('keeps a tombstone, adds a trash entry, answers the undoId, and unlinks the guest from the others', async () => {
      seedGuest(guest('g01', { partnerId: 'g02' }));
      seedGuest(guest('g02', { partnerId: 'g01' }));
      seedGuest(guest('c01', { ageGroup: 'child', parentIds: ['g01', 'g02'] }));
      const result = await one(DEVICE_A, op({ action: 'delete' }));
      expect(result).toMatchObject({ status: 'applied', undoId: expect.any(String), doc: { deletedAt: at(1) } });
      expect(rows('Guests').find(row => row.rowKey === 'g01')).toMatchObject({ deletedAt: at(1), updatedAt: at(1) });
      expect(await stored('g02')).not.toHaveProperty('partnerId');
      expect((await stored('c01'))?.parentIds).toEqual(['g02']);
      const [entry] = await docsDeps().trash.list();
      expect(entry).toMatchObject({
        undoId: result?.undoId,
        target: 'guest',
        docId: 'g01',
        label: 'Guest g01',
        deletedBy: 'Guest A',
        expiresAt: new Date(START + SECOND + 7 * 24 * 60 * 60_000).toISOString(),
        unlinkedIds: ['c01'],
      });
      expect((await one(DEVICE_A, op({ action: 'delete' })))?.status).toBe('applied');
      expect(await docsDeps().trash.list()).toHaveLength(1);
    });
  });

  describe('family boxes', () => {
    const groupOp = (fields: Partial<MutationOp>) => op({ target: 'group', docId: 'f1', ...fields });
    const storedGroup = async (id: string) => (await docsDeps().docs.group.get(id))?.doc;

    it('creates a box without lines, whatever the put sends, and patches name and position', async () => {
      const created = await one(
        DEVICE_A,
        groupOp({ action: 'put', fields: { name: 'Família A', links: [{ groupId: 'f2', kind: 'friends' }] } })
      );
      expect(created?.doc).toMatchObject({ id: 'f1', name: 'Família A', order: 0, links: [] });
      const moved = await one(
        DEVICE_B,
        groupOp({ baseUpdatedAt: at(1), fields: { position: { x: 120, y: -40 }, name: ' Família B ' } })
      );
      expect(moved?.doc).toMatchObject({ name: 'Família B', position: { x: 120, y: -40 } });
      const bad = await one(DEVICE_B, groupOp({ baseUpdatedAt: at(2), fields: { position: { x: 'far' } } }));
      expect(bad?.error).toEqual({ code: 'field-invalid', params: { field: 'position.x' } });
    });

    it('draws, changes and removes a line on both boxes at once, without conflicts', async () => {
      seedGroup(affinityGroup('f1'));
      seedGroup(affinityGroup('f2'));
      const link = (kind: string | null, base = IMPORTED_AT, caller = DEVICE_A) =>
        one(caller, groupOp({ baseUpdatedAt: base, fields: { link: { groupId: 'f2', kind } } }));
      expect((await link('friends'))?.doc).toMatchObject({ links: [{ groupId: 'f2', kind: 'friends' }] });
      expect((await storedGroup('f2'))?.links).toEqual([{ groupId: 'f1', kind: 'friends' }]);
      // Another device on an older copy changes the kind: the last word wins on both sides.
      expect((await link('acquaintances', IMPORTED_AT, DEVICE_B))?.status).toBe('applied');
      expect((await storedGroup('f1'))?.links).toEqual([{ groupId: 'f2', kind: 'acquaintances' }]);
      expect((await storedGroup('f2'))?.links).toEqual([{ groupId: 'f1', kind: 'acquaintances' }]);
      await link(null);
      expect([(await storedGroup('f1'))?.links, (await storedGroup('f2'))?.links]).toEqual([[], []]);
    });

    it('refuses a line to itself, to a missing box or of an unknown kind', async () => {
      seedGroup(affinityGroup('f1'));
      const results = await apply(
        DEVICE_A,
        groupOp({ baseUpdatedAt: IMPORTED_AT, fields: { link: { groupId: 'f1', kind: 'friends' } } }),
        groupOp({ baseUpdatedAt: IMPORTED_AT, fields: { link: { groupId: 'f9', kind: 'friends' } } }),
        groupOp({ baseUpdatedAt: IMPORTED_AT, fields: { link: { groupId: 'f2', kind: 'cousins' } } }),
        groupOp({ baseUpdatedAt: IMPORTED_AT, fields: { links: [{ groupId: 'f2', kind: 'friends' }] } })
      );
      expect(results.map(result => result.error?.code ?? result.status)).toEqual([
        'group-link-invalid',
        'group-link-invalid',
        'field-invalid',
        'applied',
      ]);
      expect((await storedGroup('f1'))?.links).toEqual([]);
    });

    it('deleting a box removes its lines from the others; the tombstone keeps its own', async () => {
      seedGroup(affinityGroup('f1', { links: [{ groupId: 'f2', kind: 'friends' }] }));
      seedGroup(affinityGroup('f2', { links: [{ groupId: 'f1', kind: 'friends' }] }));
      const result = await one(DEVICE_A, groupOp({ action: 'delete' }));
      expect(result?.doc).toMatchObject({ deletedAt: at(1), links: [{ groupId: 'f2', kind: 'friends' }] });
      expect((await storedGroup('f2'))?.links).toEqual([]);
      const [entry] = await docsDeps().trash.list();
      expect(entry).toMatchObject({ target: 'group', docId: 'f1', label: 'Família f1' });
    });

    it('a guest goes only into a box that exists; the crew may too', async () => {
      seedGroup(affinityGroup('f1'));
      seedGroup(affinityGroup('f2', { deletedAt: IMPORTED_AT }));
      seedGuest(guest('g01'));
      seedGuest(guest('s01', { ageGroup: 'staff' }));
      const results = await apply(
        DEVICE_A,
        op({ baseUpdatedAt: IMPORTED_AT, fields: { groupId: 'f1' } }),
        op({ baseUpdatedAt: IMPORTED_AT, fields: { groupId: 'f2' } }),
        op({ baseUpdatedAt: IMPORTED_AT, fields: { groupId: 'f9' } }),
        op({ docId: 's01', baseUpdatedAt: IMPORTED_AT, fields: { groupId: 'f1' } }),
        op({ baseUpdatedAt: IMPORTED_AT, fields: { groupId: null } })
      );
      expect(results.map(result => result.error?.code ?? result.status)).toEqual([
        'applied',
        'guest-group-invalid',
        'guest-group-invalid',
        'applied',
        'applied',
      ]);
      expect(await stored('g01')).not.toHaveProperty('groupId');
    });
  });

  it('refuses a doc too large for its column', () => {
    const huge = guest('g01', { notes: 'x'.repeat(40_000) });
    expect(() => writtenRow('guest', { old: null, next: huge }, { caller: DEVICE_A, at: at(0) })).toThrow(
      'doc-too-large'
    );
  });
});
