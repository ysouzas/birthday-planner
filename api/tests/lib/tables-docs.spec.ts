import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@azure/data-tables', () => import('../support/fake-tables.js'));

import { docRepos, eventRepo, trashRepo } from '../../src/lib/tables.js';
import { eventDoc, guest, IMPORTED_AT, seedGuest } from '../support/docs.js';
import { failNext, resetStore, RestError, rows, seed, TableClient } from '../support/fake-tables.js';

import type { StoredDoc, StoredTrash } from '../../src/app/docs/ports.js';
import type { Guest } from '../../src/shared/models.js';

const LATER = '2026-12-01T10:00:00.000Z';

const fresh = (doc: Guest): StoredDoc<Guest> => ({ doc, stamps: null, appliedOps: [] });

describe('lib/tables (docs)', () => {
  beforeEach(() => {
    process.env['STORAGE_CONNECTION_STRING'] = 'UseDevelopmentStorage=true';
    delete process.env['EVENT_ID'];
    resetStore();
  });

  it('creates every table once per instance', async () => {
    await docRepos().guest.listAll();
    const names = TableClient.created.map(created => created.table);
    for (const name of ['Auth', 'Guests', 'Budgets', 'Tasks', 'PartyTables', 'Meta']) {
      expect(names.filter(table => table === name)).toHaveLength(1);
    }
  });

  it('reads a production row as is: no stamps, no remembered ops, the etag as version', async () => {
    seedGuest(guest('g01'));
    const stored = await docRepos().guest.get('g01');
    expect(stored).toEqual({ doc: guest('g01'), stamps: null, appliedOps: [], version: expect.any(String) });
    expect(await docRepos().guest.get('missing')).toBeNull();
  });

  it('takes the id from the RowKey and deletedAt from its column, and skips unreadable rows', async () => {
    seed('Guests', {
      partitionKey: 'party-1',
      rowKey: 'g01',
      doc: JSON.stringify({ ...guest('other') }),
      updatedAt: IMPORTED_AT,
      deletedAt: LATER,
    });
    seed('Guests', { partitionKey: 'party-1', rowKey: 'g02', doc: '{not json', updatedAt: IMPORTED_AT });
    const all = await docRepos().guest.listAll();
    expect(all.map(row => [row.doc.id, row.doc.deletedAt])).toEqual([['g01', LATER]]);
    expect(await docRepos().guest.get('g02')).toBeNull();
  });

  it('writes the doc, updatedAt, deletedAt, stamps and ops as columns; reads them back', async () => {
    const repo = docRepos().guest;
    const doc = guest('g01', { updatedAt: LATER, deletedAt: LATER });
    const stamps = new Map([
      ['rsvp', { at: LATER, by: 'Guest A', deviceId: 'dev-a' }],
      ['__proto__', { at: LATER, by: 'Guest A' }],
    ]);
    expect(await repo.write([{ doc, stamps, appliedOps: ['op-1'] }])).toBe(true);
    const row = rows('Guests')[0];
    expect(row).toMatchObject({ partitionKey: 'party-1', rowKey: 'g01', updatedAt: LATER, deletedAt: LATER });
    expect(JSON.parse(String(row?.['doc']))).toEqual(doc);
    expect(JSON.parse(String(row?.['appliedOps']))).toEqual(['op-1']);
    const back = await repo.get('g01');
    expect(back?.stamps?.get('rsvp')).toEqual({ at: LATER, by: 'Guest A', deviceId: 'dev-a' });
    expect(back?.stamps?.get('__proto__')).toEqual({ at: LATER, by: 'Guest A' });
    expect(back?.appliedOps).toEqual(['op-1']);
  });

  it('refuses a duplicate create and a stale version, writing nothing of the batch', async () => {
    const repo = docRepos().guest;
    seedGuest(guest('g01'));
    expect(await repo.write([fresh(guest('g01'))])).toBe(false);
    const current = await repo.get('g01');
    const stale = { ...current, version: 'W/"old"' } as StoredDoc<Guest>;
    expect(await repo.write([fresh(guest('g02')), { ...stale, doc: guest('g01', { rsvp: 'confirmed' }) }])).toBe(false);
    expect(await repo.get('g02')).toBeNull();
    expect((await repo.get('g01'))?.doc.rsvp).toBe('pending');
    const ok = await repo.write([
      fresh(guest('g02')),
      { ...(current as StoredDoc<Guest>), doc: guest('g01', { rsvp: 'confirmed' }) },
    ]);
    expect(ok).toBe(true);
    expect((await repo.get('g01'))?.doc.rsvp).toBe('confirmed');
  });

  it('drops deletedAt on a replace without it (restore)', async () => {
    const repo = docRepos().guest;
    seedGuest(guest('g01', { deletedAt: LATER }));
    const current = (await repo.get('g01')) as StoredDoc<Guest>;
    const { deletedAt: _deletedAt, ...restored } = current.doc;
    expect(await repo.write([{ ...current, doc: restored }])).toBe(true);
    expect(rows('Guests')[0]).not.toHaveProperty('deletedAt');
  });

  it('splits more than 100 rows into transactions', async () => {
    const docs = Array.from({ length: 150 }, (_, i) => fresh(guest(`g${i}`)));
    expect(await docRepos().guest.write(docs)).toBe(true);
    expect(TableClient.transactions.map(t => t.size)).toEqual([100, 50]);
    expect(rows('Guests')).toHaveLength(150);
  });

  it('filters changes by updatedAt inside the partition', async () => {
    seedGuest(guest('g01'));
    seedGuest(guest('g02', { updatedAt: LATER }));
    seed('Guests', { partitionKey: 'party-2', rowKey: 'g03', doc: JSON.stringify(guest('g03')), updatedAt: LATER });
    const changed = await docRepos().guest.listChangedSince(IMPORTED_AT);
    expect(changed.map(row => row.doc.id)).toEqual(['g02']);
  });

  it('keeps the event in Meta / event and the trash in Meta / trash:<undoId>', async () => {
    expect(await eventRepo().write({ doc: eventDoc(), stamps: null, appliedOps: [] })).toBe(true);
    const entry: StoredTrash = {
      undoId: 'u1',
      target: 'guest',
      docId: 'g01',
      label: 'Guest A',
      deletedAt: LATER,
      deletedBy: 'Guest B',
      expiresAt: LATER,
      doc: guest('g01'),
      unlinkedIds: ['g03'],
    };
    await trashRepo().create([entry]);
    expect(
      rows('Meta')
        .map(row => row.rowKey)
        .sort()
    ).toEqual(['event', 'trash:u1']);
    expect((await eventRepo().get())?.doc).toEqual(eventDoc());
    expect(await trashRepo().list()).toEqual([entry]);
    expect(await trashRepo().get('u1')).toEqual(entry);
    await expect(trashRepo().create([entry])).rejects.toThrow('undo id');
    expect(await trashRepo().delete('u1')).toBe(true);
    expect(await trashRepo().delete('u1')).toBe(false);
    expect(await trashRepo().get('u1')).toBeNull();
  });

  it('hard-deletes a row once', async () => {
    seedGuest(guest('g01'));
    expect(await docRepos().guest.delete('g01')).toBe(true);
    expect(await docRepos().guest.delete('g01')).toBe(false);
  });

  it('lets unexpected storage errors through', async () => {
    failNext('Guests', 'getEntity', new RestError('boom', 503));
    await expect(docRepos().guest.get('g01')).rejects.toThrow('boom');
  });
});
